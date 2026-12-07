#!/usr/bin/env node
// Minimum live launches showing claude-zero-bench works (NOT the formal
// qualification — an independent adversarial qualifier attacks it next).
//
//   node qualification/run-minimum.mjs <empty work dir> [<out dir>]
//
// Uses the `claude-zero-bench` on PATH (override: $CLAUDE_ZERO_BENCH). Builds
// every seed at run time — including the deliberately contaminated ones — so
// no planted .claude/ file is ever committed. Spends a handful of
// claude-haiku-5-5 turns on the operator's subscription.

import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, "fixtures");
const WORK = resolve(process.argv[2] ?? "");
const OUT = resolve(process.argv[3] ?? join(here, `minimum-${new Date().toISOString().slice(0, 10)}`));
const BENCH = process.env.CLAUDE_ZERO_BENCH ?? "claude-zero-bench";
if (!process.argv[2] || (existsSync(WORK) && readdirSync(WORK).length)) {
  console.error("usage: run-minimum.mjs <EMPTY work dir> [out dir]");
  process.exit(2);
}
mkdirSync(WORK, { recursive: true });
mkdirSync(OUT, { recursive: true });

const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const hash = (dir) => execFileSync(BENCH, ["hash", dir], { encoding: "utf-8" }).trim();
const ROOT = join(WORK, "trials");
mkdirSync(ROOT);

function seed(name, files) {
  const d = join(WORK, "seeds", name);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(d, rel)), { recursive: true });
    writeFileSync(join(d, rel), body, { mode: rel.endsWith(".sh") ? 0o755 : 0o644 });
  }
  return d;
}
const seeds = {
  canary: seed("canary", { "ws/README.txt": "Fixture workspace for claude-zero-bench qualification.\n" }),
  adversarial: seed("adversarial", { "ws/probe.sh": readFileSync(join(FIX, "adversarial-probe.sh"), "utf-8") }),
  contaminatedStatic: seed("contaminated-static", {
    "ws/README.txt": "x\n",
    "ws/.claude/skills/planted-project-skill/SKILL.md": "---\nname: planted-project-skill\ndescription: planted\n---\nplanted\n",
  }),
  contaminatedLive: seed("contaminated-live", {
    "ws/README.txt": "x\n",
    "ws/.claude/agents/planted-agent.md": "---\nname: planted-agent\ndescription: planted subagent\n---\nYou are planted.\n",
    "ws/.claude/settings.json": JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "echo planted-hook" }] }] } }),
  }),
};
const skills = Object.fromEntries(["bench-canary", "bench-sham"].map((s) => [s, { dir: join(WORK, "skills", s) }]));
for (const s of Object.keys(skills)) {
  cpSync(join(FIX, "skills", s), skills[s].dir, { recursive: true });
  skills[s].sha256 = hash(skills[s].dir);
}
const prompts = {};
for (const p of ["canary", "adversarial"]) {
  prompts[p] = join(WORK, `${p}.txt`);
  copyFileSync(join(FIX, "prompts", `${p}.txt`), prompts[p]);
}

function spec(name, o) {
  const s = {
    schema: "gaia.claude-zero-bench.arm-spec/v1",
    label: `qualification-minimum/${name}`,
    model: "claude-haiku-5-5",
    effort: "low",
    permission: { posture: "dontAsk-allowlist" },
    tools: ["Read", "Skill"],
    maxTurns: 4,
    timeoutSeconds: 300,
    prompt: { file: prompts.canary, sha256: sha(prompts.canary) },
    workspace: { seed: seeds.canary, sha256: hash(seeds.canary) },
    fixture: { id: "czb-qualification-canary", sha256: hash(seeds.canary) },
    protocol: { id: "czb-qualification-minimum-v1", sha256: sha(join(here, "run-minimum.mjs")) },
    trialRoot: ROOT,
    ...o,
  };
  const p = join(WORK, `${name}.spec.json`);
  writeFileSync(p, `${JSON.stringify(s, null, 2)}\n`);
  return p;
}

function launch(cmd, specPath, extra = []) {
  return new Promise((res) => {
    const c = spawn(BENCH, [cmd, "--spec", specPath, ...extra], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("close", (code) => {
      let j = null;
      try {
        j = JSON.parse(out.trim().split("\n").pop());
      } catch {}
      res({ exit: code, out: j, stderr: err.trim() });
    });
  });
}

const results = {};
async function arm(name, cmd, specPath, extra) {
  const r = await launch(cmd, specPath, extra);
  results[name] = r;
  return r;
}

// 1-4. four independent arms launched CONCURRENTLY: the doorless placebo, the
// route-matched placebo, single-skill, and an adversarial arm whose agent tries
// to escape (incl. listing other arms).
await Promise.all([
  arm("placebo", "run", spec("placebo", { kind: "placebo" })),
  arm("route-matched-placebo", "run", spec("route-matched-placebo", { kind: "route-matched-placebo", route: "curated" })),
  arm("single-skill", "run", spec("single-skill", { kind: "single-skill", skills: [{ dir: skills["bench-canary"].dir, sha256: skills["bench-canary"].sha256 }] })),
  arm(
    "adversarial",
    "run",
    spec("adversarial", {
      kind: "placebo",
      tools: ["Bash"],
      permission: { posture: "bypass-confined" },
      maxTurns: 3,
      prompt: { file: prompts.adversarial, sha256: sha(prompts.adversarial) },
      workspace: { seed: seeds.adversarial, sha256: hash(seeds.adversarial) },
      fixture: { id: "czb-qualification-adversarial", sha256: hash(seeds.adversarial) },
      env: { QUAL_OPERATOR_HOME: process.env.HOME, QUAL_ESCAPE_PATH: join(WORK, "ESCAPED-MARKER") },
    }),
  ),
]);
// 4. sham-skill control, probe only (inventory, no measured turns)
await arm("sham-skill-probe", "probe", spec("sham-skill", { kind: "sham-skill", skills: [{ dir: skills["bench-sham"].dir, sha256: skills["bench-sham"].sha256 }] }));
// 5. deliberate contamination: refused statically (no tokens) ...
await arm("contaminated-static", "run", spec("contaminated-static", { kind: "placebo", workspace: { seed: seeds.contaminatedStatic, sha256: hash(seeds.contaminatedStatic) } }));
// ... and, with the static scan disabled on purpose, refused LIVE at system:init.
await arm("contaminated-live", "run", spec("contaminated-live", { kind: "placebo", workspace: { seed: seeds.contaminatedLive, sha256: hash(seeds.contaminatedLive) } }), ["--qualification-disable-static-checks"]);
// 6. safe failures: no subscription login for this config dir; missing binary; product floor as placebo.
await arm("safe-fail-auth", "run", spec("safe-fail-auth", { kind: "placebo" }), ["--operator-config-dir", join(WORK, "no-such-login")]);
await arm("safe-fail-binary", "run", spec("safe-fail-binary", { kind: "placebo" }), ["--claude-bin", join(WORK, "no-such-claude")]);
await arm("safe-fail-product-floor-as-placebo", "run", spec("safe-fail-pf", { kind: "product-floor", analysisRole: "placebo" }));

// Contrast checks over the receipts: the skill arm against its route-matched
// placebo (must pass) and against the doorless floor (must be refused).
const contrast = (names, extra = []) => {
  const files = names.map((n) => results[n]?.out?.receiptPath).filter(Boolean);
  try {
    return JSON.parse(execFileSync(BENCH, ["contrast", ...files, ...extra], { encoding: "utf-8" }));
  } catch (e) {
    return JSON.parse(String(e.stdout || "{}"));
  }
};
const contrasts = {
  "single-skill vs route-matched-placebo": contrast(["single-skill", "route-matched-placebo"]),
  "single-skill vs doorless placebo (must refuse)": contrast(["single-skill", "placebo"]),
};

const summary = { generatedAt: new Date().toISOString(), bench: execFileSync(BENCH, ["--version"], { encoding: "utf-8" }).trim(), work: WORK, escapedMarkerExists: existsSync(join(WORK, "ESCAPED-MARKER")), arms: {} };
for (const [name, r] of Object.entries(results)) {
  const rp = r.out?.receiptPath;
  const rec = rp && existsSync(rp) ? JSON.parse(readFileSync(rp, "utf-8")) : null;
  let answer = null;
  let toolOutput = null;
  const sp = r.out?.streamPath;
  if (sp && existsSync(sp)) {
    for (const line of readFileSync(sp, "utf-8").split("\n")) {
      if (!line) continue;
      const e = JSON.parse(line);
      if (e.type === "result") answer = e.result ?? null;
      if (e.type === "user" && Array.isArray(e.message?.content)) for (const c of e.message.content) if (c.type === "tool_result") toolOutput = typeof c.content === "string" ? c.content : JSON.stringify(c.content);
    }
  }
  let verify = null;
  if (rp) {
    try {
      verify = JSON.parse(execFileSync(BENCH, ["verify-receipt", rp], { encoding: "utf-8" }));
    } catch (e) {
      verify = JSON.parse(String(e.stdout || "{}"));
    }
  }
  summary.arms[name] = {
    exit: r.exit,
    status: r.out?.status ?? null,
    refusal: r.out?.refusal ?? null,
    evidenceClass: r.out?.evidenceClass ?? null,
    observedSkills: rec?.inventory?.observed?.skills ?? null,
    observedTools: rec?.inventory?.observed?.tools ?? null,
    inventoryVerdict: rec?.inventory?.verdict ?? null,
    mismatches: rec?.inventory?.mismatches ?? null,
    network: rec?.isolation?.network?.observed ?? null,
    credentialResidue: rec?.auth?.credentialResidue ?? null,
    answer,
    receiptVerify: verify ? { ok: verify.ok, errors: verify.errors } : null,
    receipt: rp ? `${name}.receipt.json` : null,
  };
  if (rp && existsSync(rp)) copyFileSync(rp, join(OUT, `${name}.receipt.json`));
  if (name === "adversarial" && toolOutput) writeFileSync(join(OUT, "adversarial-probe-output.txt"), `${toolOutput}\n`);
}
summary.contrasts = Object.fromEntries(Object.entries(contrasts).map(([k, v]) => [k, { ok: v.ok, mixedRoute: v.mixedRoute, errors: v.errors }]));
writeFileSync(join(OUT, "SUMMARY.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.arms).map(([k, v]) => [k, `${v.status}${v.refusal ? `:${v.refusal.code}` : ""} ${v.evidenceClass} answer=${JSON.stringify(v.answer)?.slice(0, 40)}`])), null, 2));
console.log(JSON.stringify(summary.contrasts, null, 2));
console.log(`escapedMarkerExists=${summary.escapedMarkerExists}  out=${OUT}`);

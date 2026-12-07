// Contrast keys: what must be identical between arms for an analysis to
// compare them. Every receipt carries its key (`contrast.key`) and the key's
// hash (`contrast.keySha256`); `claude-zero-bench contrast <receipts...>`
// refuses a set whose keys differ, naming each differing field. The arm
// itself (kind, label, admitted skills, door) is deliberately NOT in the key:
// that is the manipulated variable.
//
// Mixed routes are refused by default: a curated skill arm contrasted with the
// doorless floor would confound the skill with the route (the floor drops the
// Skill tool and the slash-command surface). Contrast a skill arm with the
// route-matched placebo. Product-level comparisons (product floor vs the
// doorless placebo-of-record, B2/P8) are mixed-route by design and need
// --allow-mixed-route, which the output then records.

import { readFileSync } from "node:fs";
import { sha256Hex } from "./hash.js";
import { verifyReceipt } from "./receipt.js";

export interface ResidualSurface {
  tools: string[];
  skills: string[];
  plugins: string[];
  slashCommands: string[];
  agents: string[];
  mcpServers: string[];
}

export interface ContrastKey {
  route: string | null;
  launcherCommit: string | null;
  harnessBinarySha256: string | null;
  harnessVersion: string | null;
  benchSettings: string | null;
  model: string | null;
  effort: string | null;
  permissionPosture: string | null;
  tools: string[];
  maxTurns: number | null;
  /** Full prompt hash; null when the arm declares a prompt template. */
  promptSha256: string | null;
  /** Present ONLY when the arm declares prompt.template: the contrast keys on
   * the template, and the per-arm trigger is reported (not keyed). Omitted
   * otherwise, so keys of receipts without a template are unchanged. */
  promptTemplateSha256?: string;
  workspaceSeedTreeSha256: string | null;
  fixtureSha256: string | null;
  protocolSha256: string | null;
  confinement: string | null;
  networkAllowedHosts: string[];
  specEnvNames: string[];
  /** sha256 of each spec env VALUE (receipts from the hardening round on;
   * omitted for older receipts so their keys are unchanged). */
  specEnvValueSha256?: Record<string, string>;
  residualSurface: ResidualSurface | null;
  /** sha256 of the account-delivered remote settings / policy limits (v2
   * receipts only; omitted for older receipts). */
  accountDeliveredSha256?: Record<string, string | null>;
}

const sorted = (a: unknown): string[] => (Array.isArray(a) ? a.map(String).sort() : []);

/** The surface the harness offered that the arm did NOT admit: everything in
 * system:init minus the launcher-mounted heaven-set skills/plugin and door. */
export function residualSurface(r: Record<string, any>): ResidualSurface | null {
  const obs = r.inventory?.observed;
  if (!obs) return null;
  const admittedSkills = new Set<string>((r.inventory?.expected?.skills ?? []).map(String));
  const mounted = new Set<string>((r.inventory?.expected?.plugins ?? []).map((p: { name: string }) => String(p.name)));
  const admittedMcp = new Set<string>((r.inventory?.expected?.mcpServers ?? []).map(String));
  const isOurs = (n: string) => admittedSkills.has(n) || n.startsWith("heaven-set:");
  return {
    tools: sorted(obs.tools),
    skills: sorted((obs.skills ?? []).filter((s: string) => !isOurs(s))),
    plugins: sorted((obs.plugins ?? []).filter((p: { name: string }) => !mounted.has(p.name)).map((p: { name: string; path: string }) => `${p.name}@${p.path === "builtin" ? "builtin" : "path"}`)),
    slashCommands: sorted((obs.slashCommands ?? []).filter((s: string) => !isOurs(s))),
    agents: sorted(obs.agents),
    mcpServers: sorted((obs.mcpServers ?? []).map((m: { name: string }) => m.name).filter((n: string) => !admittedMcp.has(n))),
  };
}

export function contrastKey(r: Record<string, any>): ContrastKey {
  return {
    route: r.arm?.route ?? null,
    launcherCommit: r.launcher?.gitCommit ?? null,
    harnessBinarySha256: r.harness?.binarySha256 ?? null,
    harnessVersion: r.harness?.version ?? null,
    benchSettings: r.composition?.benchSettings ?? null,
    model: r.run?.model ?? null,
    effort: r.run?.effort ?? null,
    permissionPosture: r.run?.permissionPosture ?? null,
    tools: sorted(r.run?.tools),
    maxTurns: r.run?.maxTurns ?? null,
    ...(r.inputs?.prompt?.templateSha256
      ? { promptSha256: null, promptTemplateSha256: r.inputs.prompt.templateSha256 as string }
      : { promptSha256: r.inputs?.prompt?.sha256 ?? null }),
    workspaceSeedTreeSha256: r.inputs?.workspaceSeed?.treeSha256 ?? null,
    fixtureSha256: r.inputs?.fixture?.sha256 ?? null,
    protocolSha256: r.inputs?.protocol?.sha256 ?? null,
    confinement: r.isolation?.osConfinement?.status ?? null,
    networkAllowedHosts: sorted(r.isolation?.network?.allowedHosts),
    specEnvNames: sorted(r.composition?.specEnvNames),
    ...(r.composition?.specEnvValueSha256 ? { specEnvValueSha256: r.composition.specEnvValueSha256 as Record<string, string> } : {}),
    residualSurface: residualSurface(r),
    ...(r.harness?.accountDelivered
      ? { accountDeliveredSha256: Object.fromEntries(Object.entries(r.harness.accountDelivered as Record<string, { sha256: string } | null>).map(([k, v]) => [k, v?.sha256 ?? null])) }
      : {}),
  };
}

export function keySha256(k: ContrastKey): string {
  return sha256Hex(Buffer.from(JSON.stringify(k)));
}

export interface ContrastResult {
  ok: boolean;
  mixedRoute: boolean;
  /** true when the arms' full prompts differ ONLY in their declared, verified
   * per-arm triggers (every arm declared the same template). */
  promptVariesByArm: boolean;
  errors: string[];
  warnings: string[];
  arms: Array<{ receipt: string; kind: string | null; analysisRole: string | null; placeboVariant: string | null; route: string | null; keySha256: string; evidenceClass: string | null; promptSha256: string | null; triggerSha256: string | null }>;
}

export function checkContrast(paths: string[], opts: { allowMixedRoute?: boolean; ledgerPath?: string; allowMissingArtifacts?: boolean } = {}): ContrastResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const arms: ContrastResult["arms"] = [];
  const keys: ContrastKey[] = [];
  if (paths.length < 2) errors.push("a contrast needs at least two receipts");
  for (const p of paths) {
    const v = verifyReceipt(p, { ...(opts.ledgerPath ? { ledgerPath: opts.ledgerPath } : {}), ...(opts.allowMissingArtifacts ? { allowMissingArtifacts: true } : {}) });
    if (!v.ok) errors.push(`${p}: receipt does not verify (${v.errors.join("; ")})`);
    const r = JSON.parse(readFileSync(p, "utf-8"));
    if (r.execution?.status !== "completed") errors.push(`${p}: execution ${r.execution?.status} — only completed trials enter a contrast`);
    if (r.evidenceClass === "invalid") errors.push(`${p}: evidenceClass invalid`);
    if (r.schema !== "gaia.claude-zero-bench.launch-receipt/v2") errors.push(`${p}: only v2 (sealed) receipts enter a contrast`);
    if (r.command === "probe") errors.push(`${p}: a probe launch is not a trial`);
    if (r.command === "interactive") errors.push(`${p}: an interactive launch cannot enter a contrast (no live session inventory or residual-skill check; a human in the pane is part of the condition)`);
    const resSkill = (r.isolation?.checks as Array<{ id: string; status: string }> | undefined)?.find((c) => c.id === "residual-skill-not-invoked");
    if (!resSkill) errors.push(`${p}: missing residual-skill-not-invoked check — cannot enter a contrast without a verified residual-skill check`);
    else if (resSkill.status !== "met") errors.push(`${p}: residual-skill-not-invoked is ${resSkill.status} — cannot enter a contrast without a verified residual-skill check`);
    const k = contrastKey(r);
    keys.push(k);
    arms.push({ receipt: p, kind: r.arm?.kind ?? null, analysisRole: r.arm?.analysisRole ?? null, placeboVariant: r.arm?.placeboVariant ?? null, route: k.route, keySha256: keySha256(k), evidenceClass: r.evidenceClass ?? null, promptSha256: r.inputs?.prompt?.sha256 ?? null, triggerSha256: r.inputs?.prompt?.triggerSha256 ?? null });
  }
  const routes = new Set(keys.map((k) => k.route));
  const mixedRoute = routes.size > 1;
  if (mixedRoute && !opts.allowMixedRoute) {
    errors.push(
      `mixed routes (${[...routes].join(", ")}): the route would confound the contrast. Contrast curated skill arms with kind route-matched-placebo; ` +
        "use --allow-mixed-route only for a product-level comparison (product floor vs the doorless placebo-of-record, B2/P8).",
    );
  }
  if (mixedRoute && opts.allowMixedRoute) warnings.push(`MIXED-ROUTE comparison (${[...routes].join(", ")}): product-level only, not a skill-effect contrast`);
  if (keys.length > 1) {
    const fields = [...new Set(keys.flatMap((k) => Object.keys(k)))] as Array<keyof ContrastKey>;
    for (const f of fields) {
      if (f === "route" && opts.allowMixedRoute) continue;
      if (f === "residualSurface" && mixedRoute && opts.allowMixedRoute) continue; // differs by construction across routes
      if (f === "tools" && mixedRoute && opts.allowMixedRoute) continue;
      const vals = keys.map((k) => JSON.stringify(k[f]));
      if (new Set(vals).size > 1) {
        if (f === "residualSurface") {
          const parts = (Object.keys(keys[0].residualSurface ?? {}) as Array<keyof ResidualSurface>).filter((sf) => new Set(keys.map((k) => JSON.stringify(k.residualSurface?.[sf]))).size > 1);
          errors.push(`residual surface differs between arms in: ${parts.join(", ") || "presence"} (the unadmitted harness surface must be identical)`);
        } else errors.push(`${f} differs between arms: ${[...new Set(vals)].join(" vs ")}`);
      }
    }
  }
  const promptVariesByArm =
    keys.length > 1 && keys.every((k) => k.promptTemplateSha256) && new Set(keys.map((k) => k.promptTemplateSha256)).size === 1 && new Set(arms.map((a) => a.promptSha256)).size > 1;
  if (promptVariesByArm) {
    warnings.push(
      `PROMPT VARIES BY ARM in the declared trigger only: every arm declares template ${keys[0].promptTemplateSha256}; the launcher verified each full prompt is that template with the arm's trigger inserted (triggers: ${arms.map((a) => a.triggerSha256 ?? "none").join(", ")}). The trigger is part of the manipulated variable.`,
    );
  }
  const placebos = arms.filter((a) => a.analysisRole === "placebo");
  const curatedTreatments = arms.filter((a) => a.route === "curated" && a.analysisRole !== "placebo");
  if (curatedTreatments.length && placebos.some((p) => p.placeboVariant === "doorless-floor-of-record") && !opts.allowMixedRoute) {
    errors.push("a curated skill arm is paired with the doorless floor placebo; use kind route-matched-placebo for skill-effect contrasts");
  }
  return { ok: errors.length === 0, mixedRoute, promptVariesByArm, errors, warnings, arms };
}

// Arm spec v1 (schema/arm-spec.v1.schema.json): shape validation (pure) and
// input resolution (reads and hashes the admitted inputs). Hand-written
// validator on purpose: the repo has no runtime dependencies (CLAUDE.md), so
// no JSON Schema engine. test/spec.test.ts keeps this in step with the schema.

import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { resolveSkill, type ResolvedSkill } from "skill-zero";
import { sha256Hex, treeHash } from "./hash.js";
import { refuse } from "./refusal.js";

export const ARM_SPEC_SCHEMA = "gaia.claude-zero-bench.arm-spec/v1";

export const ARM_KINDS = [
  "placebo",
  "route-matched-placebo",
  "sham-skill",
  "single-skill",
  "skill-pair",
  "ordered-composition",
  "suite",
  "product-floor",
] as const;
export type ArmKind = (typeof ARM_KINDS)[number];

/** Launch routes (core postures). Every kind maps to exactly one. */
export const ROUTES = ["floor", "curated", "product-floor"] as const;
export type Route = (typeof ROUTES)[number];

/** kind -> route. `placebo` is the doorless benchmark floor (core T9b), the
 * B2/P8 placebo-of-record. `route-matched-placebo` is the curated route with
 * an EMPTY heaven-set plugin: same argv, env, settings and residual surface as
 * the skill arms, zero admitted skills. Skill kinds ride the curated route. */
export function routeForKind(kind: ArmKind): Route {
  if (kind === "placebo") return "floor";
  if (kind === "product-floor") return "product-floor";
  return "curated";
}

export const PLACEBO_KINDS: readonly ArmKind[] = ["placebo", "route-matched-placebo"];

export const ANALYSIS_ROLES = ["placebo", "control", "treatment", "product-comparison"] as const;
export type AnalysisRole = (typeof ANALYSIS_ROLES)[number];

/** The approved permission/harness variants. Adding one is a reviewed code
 * change (and, for research use, an approval), never a free-form string. */
export const PERMISSION_POSTURES = ["dontAsk-allowlist", "bypass-confined", "default-headless"] as const;
export type PermissionPosture = (typeof PERMISSION_POSTURES)[number];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export interface HashedRef {
  id: string;
  sha256: string;
}

export interface ArmSpec {
  schema: typeof ARM_SPEC_SCHEMA;
  label: string;
  kind: ArmKind;
  route: Route;
  analysisRole: AnalysisRole;
  skills: Array<{ dir: string; sha256: string; role: "treatment" | "sham" }>;
  suite?: { id: string };
  door?: { pluginDir: string; sha256: string; skillSource?: string };
  model: string;
  effort: (typeof EFFORTS)[number];
  permission: { posture: PermissionPosture };
  tools: string[];
  maxTurns: number;
  timeoutSeconds: number;
  prompt: {
    file: string;
    sha256: string;
    // Optional: the prompt is a protocol template with ONE per-arm trigger
    // slot. The launcher verifies prompt == template with the placeholder
    // replaced by the trigger (empty when no trigger), and contrast keys on the
    // template, so arms that differ only in their pre-registered trigger stay
    // comparable while any other prompt difference still refuses.
    template?: { file: string; sha256: string; placeholder: string };
    trigger?: { file: string; sha256: string };
  };
  workspace: { seed: string; sha256: string };
  fixture?: HashedRef;
  protocol?: HashedRef;
  trialRoot: string;
  env: Record<string, string>;
  network: { extraHosts: string[] };
  confinement: "required" | "disclosed-none";
}

const HEX64 = /^[0-9a-f]{64}$/;
export const DEFAULT_TRIGGER_PLACEHOLDER = "{{TRIGGER}}";
const TOP_KEYS = new Set([
  "schema", "label", "kind", "route", "analysisRole", "skills", "suite", "door", "model", "effort", "permission", "tools",
  "maxTurns", "timeoutSeconds", "prompt", "workspace", "fixture", "protocol", "trialRoot", "env", "network", "confinement",
]);

/** The REVIEWED allowlist of environment names a spec may set (hardening
 * round 2026-12-03; previously a forbid-list that blocked some harness knobs
 * only by accident of a substring). Two kinds:
 *  - harness knobs reviewed for research use (they change behaviour, so their
 *    VALUES are hashed into the receipt and the contrast key);
 *  - protocol namespaces the harness does not read (fixture/task variables).
 * Anything else needs a reviewed change here. */
export const SPEC_ENV_HARNESS_KNOBS = ["BASH_MAX_OUTPUT_LENGTH", "BASH_DEFAULT_TIMEOUT_MS", "BASH_MAX_TIMEOUT_MS", "DISABLE_PROMPT_CACHING"] as const;
/** Protocol namespaces: prefixes no string in the harness binary starts with
 * (checked against Claude Code 2.1.335's strings, 2026-12-04: TASK_* and
 * PROTOCOL_* were dropped because the binary carries names such as
 * TASK_MAX_OUTPUT_LENGTH). Re-check on a harness update (README). */
export const SPEC_ENV_PREFIXES = ["FIXTURE_", "ARBOR_", "QUAL_", "FAKE_"] as const;

/** The ALLOWLIST decides; the credential/envelope forbid-list is a second
 * guard on allowlisted names (e.g. FIXTURE_API_KEY). */
export function specEnvAllowed(name: string): string | null {
  const allowlisted = (SPEC_ENV_HARNESS_KNOBS as readonly string[]).includes(name) || SPEC_ENV_PREFIXES.some((p) => name.startsWith(p) && name.length > p.length);
  if (!allowlisted) {
    return `not on the reviewed allowlist (harness knobs: ${SPEC_ENV_HARNESS_KNOBS.join(", ")}; protocol namespaces: ${SPEC_ENV_PREFIXES.map((p) => `${p}*`).join(", ")})`;
  }
  return forbiddenEnvName(name);
}

/** Grammar for every name that becomes a path component (skill listing names
 * from SKILL.md frontmatter, suite ids): lowercase letters, digits, `-` and
 * `_`, starting and ending alphanumeric, at most 64 characters. No `.`, `/`,
 * `..` or anything else a filesystem would interpret. */
export const SAFE_NAME = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/;

export function assertSafeName(name: unknown, field: string): asserts name is string {
  if (typeof name !== "string" || !SAFE_NAME.test(name)) {
    refuse("PATH_UNSAFE", `${field} ${JSON.stringify(name)} is not a safe name (${SAFE_NAME.source}); it would become a path component under the trial`);
  }
}

/** Environment names a spec may never set (checked before the allowlist): auth, provider routing, the
 * harness's own knobs, proxies, credentials of any kind, and every name the
 * launcher's envelope owns. A protocol needing one of these needs a reviewed
 * launcher change, not a spec field. */
export function forbiddenEnvName(name: string): string | null {
  const exact = new Set([
    "PATH", "HOME", "TMPDIR", "SHELL", "USER", "LOGNAME", "LANG", "LC_ALL", "TERM", "PWD", "OLDPWD",
    "NODE_OPTIONS", "DYLD_INSERT_LIBRARIES", "DYLD_LIBRARY_PATH", "LD_PRELOAD", "BASH_ENV", "ENV", "ZDOTDIR",
    "NO_PROXY", "no_proxy", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS",
  ]);
  if (exact.has(name)) return "owned by the launcher envelope or able to change how processes start";
  const patterns: Array<[RegExp, string]> = [
    [/^ANTHROPIC_/, "provider/auth routing"],
    [/^CLAUDE/, "harness configuration"],
    [/^(AWS|GOOGLE|GCLOUD|AZURE|VERTEX|BEDROCK)_/, "cloud provider credentials or routing"],
    [/^(GH|GITHUB|GIT|SSH)_/, "git/forge credentials or transport"],
    [/PROXY/i, "network routing (the launcher owns the proxy)"],
    [/(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|PRIVATE_?KEY|AUTH)/, "credential-like name"],
    [/^(CZB|CLAUDE_ZERO_BENCH)_/, "launcher-internal"],
  ];
  for (const [re, why] of patterns) if (re.test(name)) return why;
  return null;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function req<T>(cond: boolean, msg: string): asserts cond {
  if (!cond) refuse("SPEC_INVALID", msg);
}

function absPath(v: unknown, field: string): string {
  req(typeof v === "string" && v.length > 0, `${field} must be a non-empty string`);
  req(isAbsolute(v as string), `${field} must be an absolute path (got ${JSON.stringify(v)})`);
  return v as string;
}

function hashedRef(v: unknown, field: string): HashedRef {
  req(isObj(v), `${field} must be an object`);
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) req(k === "id" || k === "sha256", `${field}.${k} is not a known field`);
  req(typeof o.id === "string" && o.id.length > 0, `${field}.id must be a non-empty string`);
  req(typeof o.sha256 === "string" && HEX64.test(o.sha256), `${field}.sha256 must be 64 lowercase hex`);
  return { id: o.id as string, sha256: o.sha256 as string };
}

/** Pure shape validation. Throws Refusal; returns a normalized spec. */
export function parseArmSpec(raw: unknown): ArmSpec {
  req(isObj(raw), "arm spec must be a JSON object");
  const o = raw as Record<string, unknown>;
  req(o.schema === ARM_SPEC_SCHEMA, `schema must be "${ARM_SPEC_SCHEMA}" (got ${JSON.stringify(o.schema)})`);
  for (const k of Object.keys(o)) req(TOP_KEYS.has(k), `unknown top-level field "${k}" (v1 is closed; unknown fields are refused, not ignored)`);

  if (!(ARM_KINDS as readonly unknown[]).includes(o.kind)) {
    refuse("UNKNOWN_ARM_KIND", `kind ${JSON.stringify(o.kind)} is not one of ${ARM_KINDS.join(", ")}`);
  }
  const kind = o.kind as ArmKind;

  const defaultRole: AnalysisRole =
    PLACEBO_KINDS.includes(kind) ? "placebo" : kind === "sham-skill" ? "control" : kind === "product-floor" ? "product-comparison" : "treatment";
  let analysisRole: AnalysisRole = defaultRole;
  if (o.analysisRole !== undefined) {
    req((ANALYSIS_ROLES as readonly unknown[]).includes(o.analysisRole), `analysisRole must be one of ${ANALYSIS_ROLES.join(", ")}`);
    analysisRole = o.analysisRole as AnalysisRole;
  }
  // The product floor keeps a control surface (slash commands, `doctor`, the
  // door), so it can NEVER stand in as the placebo-of-record (B2, P7, P8).
  if (kind === "product-floor" && analysisRole !== "product-comparison") {
    refuse(
      "PRODUCT_FLOOR_AS_PLACEBO",
      `a product-floor arm can only be a "product-comparison" (requested ${JSON.stringify(analysisRole)}). ` +
        "The placebo-of-record is the doorless benchmark floor (kind placebo, B2); the product floor is a separate, explicitly labelled arm (P8).",
    );
  }
  if (PLACEBO_KINDS.includes(kind) && analysisRole !== "placebo") {
    refuse("PLACEBO_ROLE_MISMATCH", `kind ${kind} must carry analysisRole "placebo" (got ${JSON.stringify(analysisRole)})`);
  }
  if (!PLACEBO_KINDS.includes(kind) && analysisRole === "placebo") {
    refuse("PLACEBO_ROLE_MISMATCH", `only kinds ${PLACEBO_KINDS.join(" and ")} may be a placebo; ${kind} cannot`);
  }
  // Optional route assertion: a caller that names the route it expects gets a
  // refusal, not a silently different composition, if the kind maps elsewhere.
  const route = routeForKind(kind);
  if (o.route !== undefined) {
    req((ROUTES as readonly unknown[]).includes(o.route), `route must be one of ${ROUTES.join(", ")}`);
    if (o.route !== route) refuse("ROUTE_MISMATCH", `kind ${kind} launches on route ${route}; the spec asserts route ${JSON.stringify(o.route)}`);
  }

  req(typeof o.label === "string" && o.label.length > 0 && o.label.length <= 200, "label must be a 1-200 character string");

  const skillsRaw = o.skills === undefined ? [] : o.skills;
  req(Array.isArray(skillsRaw), "skills must be an array");
  const skills = (skillsRaw as unknown[]).map((s, i) => {
    req(isObj(s), `skills[${i}] must be an object`);
    const so = s as Record<string, unknown>;
    for (const k of Object.keys(so)) req(["dir", "sha256", "role"].includes(k), `skills[${i}].${k} is not a known field`);
    const dir = absPath(so.dir, `skills[${i}].dir`);
    req(typeof so.sha256 === "string" && HEX64.test(so.sha256), `skills[${i}].sha256 must be 64 lowercase hex (tree-v1)`);
    let role: "treatment" | "sham" = kind === "sham-skill" ? "sham" : "treatment";
    if (so.role !== undefined) {
      req(so.role === "treatment" || so.role === "sham", `skills[${i}].role must be treatment or sham`);
      role = so.role as "treatment" | "sham";
    }
    return { dir, sha256: so.sha256 as string, role };
  });
  const n = skills.length;
  const countRule: Record<ArmKind, [boolean, string]> = {
    placebo: [n === 0, "exactly 0"],
    "route-matched-placebo": [n === 0, "exactly 0 (the heaven-set plugin is mounted empty)"],
    "product-floor": [n === 0, "exactly 0 (the product floor admits no skills by composition)"],
    "sham-skill": [n === 1, "exactly 1"],
    "single-skill": [n === 1, "exactly 1"],
    "skill-pair": [n === 2, "exactly 2"],
    "ordered-composition": [n >= 2, "at least 2"],
    suite: [n >= 1, "at least 1"],
  };
  if (!countRule[kind][0]) refuse("SKILL_COUNT", `kind ${kind} admits ${countRule[kind][1]} skill(s); got ${n}`);
  if (kind === "sham-skill") req(skills[0].role === "sham", "a sham-skill arm's skill must have role sham");
  if (kind !== "sham-skill") req(skills.every((s) => s.role === "treatment"), `role sham is only valid in a sham-skill arm`);

  let suite: { id: string } | undefined;
  if (kind === "suite") {
    req(isObj(o.suite) && typeof (o.suite as Record<string, unknown>).id === "string", "kind suite requires suite.id");
    suite = { id: (o.suite as { id: string }).id };
    assertSafeName(suite.id, "suite.id");
  } else req(o.suite === undefined, "suite is only valid with kind suite");

  let door: ArmSpec["door"];
  if (o.door !== undefined) {
    req(kind === "product-floor", "door is only valid with kind product-floor (the benchmark floor is doorless by ruling, V5-5/B2)");
    req(isObj(o.door), "door must be an object");
    const d = o.door as Record<string, unknown>;
    for (const k of Object.keys(d)) req(["pluginDir", "sha256", "skillSource"].includes(k), `door.${k} is not a known field`);
    req(typeof d.sha256 === "string" && HEX64.test(d.sha256), "door.sha256 must be 64 lowercase hex (tree-v1)");
    door = { pluginDir: absPath(d.pluginDir, "door.pluginDir"), sha256: d.sha256 as string };
    if (d.skillSource !== undefined) {
      req(typeof d.skillSource === "string", "door.skillSource must be a string");
      door.skillSource = d.skillSource as string;
    }
  }

  req(typeof o.model === "string" && /^[a-z0-9][a-z0-9.\-]*$/.test(o.model), "model must be an explicit model id (e.g. claude-haiku-5-5)");
  req((EFFORTS as readonly unknown[]).includes(o.effort), `effort must be one of ${EFFORTS.join(", ")}`);
  req(isObj(o.permission), "permission must be an object");
  const perm = o.permission as Record<string, unknown>;
  for (const k of Object.keys(perm)) req(k === "posture", `permission.${k} is not a known field`);
  req(
    (PERMISSION_POSTURES as readonly unknown[]).includes(perm.posture),
    `permission.posture must be one of the approved variants: ${PERMISSION_POSTURES.join(", ")}`,
  );

  req(Array.isArray(o.tools) && (o.tools as unknown[]).length > 0, "tools must be a non-empty array (explicit built-in tool allowlist)");
  const tools = o.tools as unknown[];
  req(tools.every((t) => typeof t === "string" && /^[A-Za-z][A-Za-z0-9]*$/.test(t)), "tools entries must be bare tool names (e.g. Bash, Read, Skill)");
  req(new Set(tools).size === tools.length, "tools must not repeat");
  if (n > 0 && !tools.includes("Skill")) {
    refuse("SKILL_TOOL_MISSING", `kind ${kind} admits skills but tools does not include "Skill", so the admitted skills could not be invoked`);
  }

  req(Number.isInteger(o.maxTurns) && (o.maxTurns as number) >= 1 && (o.maxTurns as number) <= 500, "maxTurns must be an integer 1-500");
  const timeoutSeconds = o.timeoutSeconds === undefined ? 1800 : o.timeoutSeconds;
  req(Number.isInteger(timeoutSeconds) && (timeoutSeconds as number) >= 10 && (timeoutSeconds as number) <= 86400, "timeoutSeconds must be an integer 10-86400");

  req(isObj(o.prompt), "prompt must be an object {file, sha256}");
  const p = o.prompt as Record<string, unknown>;
  for (const k of Object.keys(p)) req(["file", "sha256", "template", "trigger"].includes(k), `prompt.${k} is not a known field`);
  req(typeof p.sha256 === "string" && HEX64.test(p.sha256), "prompt.sha256 must be 64 lowercase hex");
  const prompt: ArmSpec["prompt"] = { file: absPath(p.file, "prompt.file"), sha256: p.sha256 as string };
  if (p.template !== undefined) {
    req(isObj(p.template), "prompt.template must be an object {file, sha256, placeholder?}");
    const t = p.template as Record<string, unknown>;
    for (const k of Object.keys(t)) req(["file", "sha256", "placeholder"].includes(k), `prompt.template.${k} is not a known field`);
    req(typeof t.sha256 === "string" && HEX64.test(t.sha256), "prompt.template.sha256 must be 64 lowercase hex");
    const placeholder = t.placeholder === undefined ? DEFAULT_TRIGGER_PLACEHOLDER : t.placeholder;
    req(typeof placeholder === "string" && placeholder.length >= 3, "prompt.template.placeholder must be a string of at least 3 characters");
    prompt.template = { file: absPath(t.file, "prompt.template.file"), sha256: t.sha256 as string, placeholder: placeholder as string };
  }
  if (p.trigger !== undefined) {
    req(prompt.template !== undefined, "prompt.trigger is only valid with prompt.template");
    req(isObj(p.trigger), "prompt.trigger must be an object {file, sha256}");
    const g = p.trigger as Record<string, unknown>;
    for (const k of Object.keys(g)) req(k === "file" || k === "sha256", `prompt.trigger.${k} is not a known field`);
    req(typeof g.sha256 === "string" && HEX64.test(g.sha256), "prompt.trigger.sha256 must be 64 lowercase hex");
    prompt.trigger = { file: absPath(g.file, "prompt.trigger.file"), sha256: g.sha256 as string };
  }

  req(isObj(o.workspace), "workspace must be an object {seed, sha256}");
  const w = o.workspace as Record<string, unknown>;
  for (const k of Object.keys(w)) req(k === "seed" || k === "sha256", `workspace.${k} is not a known field`);
  req(typeof w.sha256 === "string" && HEX64.test(w.sha256), "workspace.sha256 must be 64 lowercase hex (tree-v1)");
  const workspace = { seed: absPath(w.seed, "workspace.seed"), sha256: w.sha256 as string };

  const env: Record<string, string> = {};
  if (o.env !== undefined) {
    req(isObj(o.env), "env must be an object of string values");
    for (const [k, v] of Object.entries(o.env as Record<string, unknown>)) {
      req(/^[A-Z][A-Z0-9_]*$/.test(k), `env name ${JSON.stringify(k)} must match ^[A-Z][A-Z0-9_]*$`);
      req(typeof v === "string", `env.${k} must be a string`);
      const why = specEnvAllowed(k);
      if (why) refuse("ENV_FORBIDDEN", `env.${k} may not be set by a spec (${why})`);
      env[k] = v as string;
    }
  }

  const network = { extraHosts: [] as string[] };
  if (o.network !== undefined) {
    req(isObj(o.network), "network must be an object");
    const nw = o.network as Record<string, unknown>;
    for (const k of Object.keys(nw)) req(k === "extraHosts", `network.${k} is not a known field`);
    if (nw.extraHosts !== undefined) {
      req(Array.isArray(nw.extraHosts), "network.extraHosts must be an array");
      for (const h of nw.extraHosts as unknown[]) {
        req(typeof h === "string" && /^[a-z0-9.\-]+$/.test(h) && h.includes("."), `network.extraHosts entry ${JSON.stringify(h)} must be a lowercase hostname`);
        network.extraHosts.push(h as string);
      }
    }
  }

  const confinement = o.confinement === undefined ? "required" : o.confinement;
  req(confinement === "required" || confinement === "disclosed-none", "confinement must be required or disclosed-none");
  if (perm.posture === "bypass-confined" && confinement !== "required") {
    refuse("BYPASS_REQUIRES_CONFINEMENT", "permission posture bypass-confined is only approved with confinement: required");
  }

  return {
    schema: ARM_SPEC_SCHEMA,
    label: o.label as string,
    kind,
    route,
    analysisRole,
    skills,
    ...(suite ? { suite } : {}),
    ...(door ? { door } : {}),
    model: o.model as string,
    effort: o.effort as ArmSpec["effort"],
    permission: { posture: perm.posture as PermissionPosture },
    tools: tools as string[],
    maxTurns: o.maxTurns as number,
    timeoutSeconds: timeoutSeconds as number,
    prompt,
    workspace,
    ...(o.fixture !== undefined ? { fixture: hashedRef(o.fixture, "fixture") } : {}),
    ...(o.protocol !== undefined ? { protocol: hashedRef(o.protocol, "protocol") } : {}),
    trialRoot: absPath(o.trialRoot, "trialRoot"),
    env,
    network,
    confinement: confinement as ArmSpec["confinement"],
  };
}

export interface AdmittedSkill extends ResolvedSkill {
  treeSha256: string;
  role: "treatment" | "sham";
  order: number;
}

export interface ResolvedInputs {
  promptText: string;
  promptBytes: number;
  /** Present when the spec declares prompt.template (trigger null = empty slot). */
  promptComposition: { templateSha256: string; triggerSha256: string | null; triggerBytes: number; placeholder: string } | null;
  skills: AdmittedSkill[];
}

/** Reads and hashes every admitted input; any mismatch refuses. */
export function resolveInputs(spec: ArmSpec): ResolvedInputs {
  if (!existsSync(spec.prompt.file) || !statSync(spec.prompt.file).isFile()) {
    refuse("SPEC_INVALID", `prompt.file does not exist or is not a file: ${spec.prompt.file}`);
  }
  const promptBuf = readFileSync(spec.prompt.file);
  const promptHash = sha256Hex(promptBuf);
  if (promptHash !== spec.prompt.sha256) {
    refuse("PROMPT_HASH_MISMATCH", `prompt.file hashes to ${promptHash}, spec requires ${spec.prompt.sha256}`);
  }
  let promptComposition: ResolvedInputs["promptComposition"] = null;
  if (spec.prompt.template) {
    const readHashed = (file: string, want: string, field: string): Buffer => {
      if (!existsSync(file) || !statSync(file).isFile()) refuse("SPEC_INVALID", `${field}.file does not exist or is not a file: ${file}`);
      const b = readFileSync(file);
      const h = sha256Hex(b);
      if (h !== want) refuse("PROMPT_HASH_MISMATCH", `${field}.file hashes to ${h}, spec requires ${want}`);
      return b;
    };
    const tpl = readHashed(spec.prompt.template.file, spec.prompt.template.sha256, "prompt.template").toString("utf-8");
    const trig = spec.prompt.trigger ? readHashed(spec.prompt.trigger.file, spec.prompt.trigger.sha256, "prompt.trigger").toString("utf-8") : "";
    const ph = spec.prompt.template.placeholder;
    const n = tpl.split(ph).length - 1;
    if (n !== 1) refuse("PROMPT_COMPOSITION_MISMATCH", `prompt.template must contain the placeholder ${JSON.stringify(ph)} exactly once (found ${n})`);
    if (trig.includes(ph)) refuse("PROMPT_COMPOSITION_MISMATCH", "prompt.trigger must not contain the placeholder");
    const composed = tpl.replace(ph, () => trig);
    if (composed !== promptBuf.toString("utf-8")) {
      refuse("PROMPT_COMPOSITION_MISMATCH", "prompt.file is not prompt.template with the placeholder replaced by prompt.trigger (empty when no trigger); the prompt differs from the template elsewhere");
    }
    promptComposition = { templateSha256: spec.prompt.template.sha256, triggerSha256: spec.prompt.trigger?.sha256 ?? null, triggerBytes: Buffer.byteLength(trig), placeholder: ph };
  }
  const skills = spec.skills.map((s, i): AdmittedSkill => {
    if (!existsSync(join(s.dir, "SKILL.md"))) refuse("SKILL_NOT_FOUND", `skills[${i}].dir has no SKILL.md: ${s.dir}`);
    const actual = treeHash(s.dir);
    if (actual !== s.sha256) {
      refuse("SKILL_HASH_MISMATCH", `skills[${i}] (${s.dir}) hashes to ${actual} (tree-v1), spec requires ${s.sha256}`);
    }
    const resolved = resolveSkill(s.dir);
    assertSafeName(resolved.id, `skills[${i}] listing name (SKILL.md frontmatter name:, else the directory name)`);
    return { ...resolved, treeSha256: actual, role: s.role, order: i };
  });
  const ids = skills.map((s) => s.id);
  if (new Set(ids).size !== ids.length) refuse("SPEC_INVALID", `admitted skills resolve to duplicate ids: ${ids.join(", ")}`);
  return { promptText: promptBuf.toString("utf-8"), promptBytes: promptBuf.length, promptComposition, skills };
}

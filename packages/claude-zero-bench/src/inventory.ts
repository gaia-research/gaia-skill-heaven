// Effective-inventory verification against the harness's own system:init
// event (stream-json). Fail closed: anything not expected for this arm — a
// skill, plugin, MCP server, agent, slash command, tool, hook, a different
// model/cwd/permission mode, an API key source — refuses the trial. Residuals
// the harness cannot remove are named in RESIDUALS with their source, never
// silently tolerated. Founder ruling "dont pin": a new Claude Code version
// that changes the inventory fails here and the allowlist is re-probed, not
// widened by guess.

export interface Residual {
  kind: "skill" | "plugin" | "agent" | "slash_command";
  name: string;
  routes: Array<"floor" | "curated" | "product-floor">;
  source: string;
}

const PROBE_2_1_335 = "probed claude 2.1.335, 2026-12-03 (packages/claude-zero-bench/qualification/PROBES.md)";

const BUILTIN_COMMANDS_2_1_335 = [
  "advisor", "agents", "auto-mode-setup", "autocompact", "clear", "color", "compact", "config", "output-style", "context",
  "effort", "fast", "focus", "heapdump", "init", "mcp", "import", "model", "__remote-workflow", "workflow-launch-exec",
  "reload-plugins", "reload-skills", "rename", "ultrareview", "security-review", "usage", "insights", "recap", "skill-doctor",
  "goal", "design-consent", "design-revoke", "list-agents", "team-onboarding",
];

/** Tools a route removes even when requested (F6: --disable-slash-commands
 * removes the Skill tool at the doorless floor). */
export function routeRemovesTool(route: ExpectedInventory["route"], tool: string): boolean {
  return route === "floor" && tool === "Skill";
}

/** Skill names that are residuals (listed but not admitted) for a route. */
export function residualSkillNames(route: ExpectedInventory["route"], residuals: Residual[] = RESIDUALS): string[] {
  return residuals.filter((r) => r.kind === "skill" && r.routes.includes(route)).map((r) => r.name);
}

/** Named, allowlisted residuals per route. A residual is tolerated if present
 * (never required); anything else fails closed. */
export const RESIDUALS: Residual[] = [
  // Built-in plugins (path "builtin"). The curated route disables all five with
  // a session-only --settings value (compose.ts CURATED_BENCH_SETTINGS), so on
  // curated they are NOT allowlisted: one reappearing means the knob stopped
  // working and the launch fails closed. The floor and product floor keep
  // core's composition untouched, so they still list them.
  ...["cc-plugin-agents-md", "cc-plugin-telemetry", "cc-plugin-privacy", "cc-plugin-plugin-authoring", "cc-plugin-verbs"].map(
    (name): Residual => ({ kind: "plugin", name, routes: ["floor", "product-floor"], source: `built into the binary (path "builtin"); disabled on curated by --settings enabledPlugins; ${PROBE_2_1_335}` }),
  ),
  // Bundled skills that survive CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1 on every
  // route that keeps slash commands. `doctor` is the P8 finding (irreducible
  // while slash commands remain). `design` is an artifact-type command that
  // also survives CLAUDE_CODE_DISABLE_ARTIFACT=1 and settings
  // enableArtifact:false (probed). `plugin-authoring` comes from the builtin
  // cc-plugin-plugin-authoring plugin, which the curated route disables.
  // A trial whose agent INVOKES a residual is flagged
  // (residual-skill-not-invoked): tolerated in the listing, never in use.
  ...["design", "doctor"].map(
    (name): Residual => ({ kind: "skill", name, routes: ["curated", "product-floor"], source: `bundled skill surviving CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1, CLAUDE_CODE_DISABLE_ARTIFACT=1 and enableArtifact:false (doctor: P8 irreducible residual); ${PROBE_2_1_335}` }),
  ),
  { kind: "skill", name: "plugin-authoring", routes: ["product-floor"], source: `skill of the builtin cc-plugin-plugin-authoring plugin (removed on curated by --settings enabledPlugins); ${PROBE_2_1_335}` },
  // Built-in slash commands present whenever slash commands are not disabled
  // (curated, product-floor). Unnamespaced commands from user/project
  // .claude/commands cannot load under --setting-sources '' and a fresh config
  // dir, but the list is still enumerated so that anything new fails closed.
  ...BUILTIN_COMMANDS_2_1_335.map(
    (name): Residual => ({ kind: "slash_command", name, routes: ["curated", "product-floor"], source: `built-in command; ${PROBE_2_1_335}` }),
  ),
  ...["claude", "Explore", "general-purpose", "Plan", "statusline-setup"].map(
    (name): Residual => ({ kind: "agent", name, routes: ["floor", "curated", "product-floor"], source: `built-in subagent type; ${PROBE_2_1_335}` }),
  ),
];

export interface ExpectedInventory {
  route: "floor" | "curated" | "product-floor";
  model: string;
  permissionMode: string;
  cwd: string;
  tools: string[];
  skills: string[]; // exact admitted listing names
  plugins: Array<{ name: string; path: string }>; // launcher-mounted, non-builtin
  mcpServers: string[];
  harnessVersion: string;
}

export interface ObservedInventory {
  tools: string[];
  skills: string[];
  slashCommands: string[];
  mcpServers: Array<{ name: string; status?: string }>;
  plugins: Array<{ name: string; path: string; source?: string }>;
  agents: string[];
  model: string | null;
  permissionMode: string | null;
  cwd: string | null;
  apiKeySource: string | null;
  claudeCodeVersion: string | null;
  outputStyle: string | null;
  additionalDirectories: string[];
  sandboxEnabled: boolean | null;
}

export function observeInit(e: Record<string, unknown>): ObservedInventory {
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    tools: arr(e.tools).map(String),
    skills: arr(e.skills).map(String),
    slashCommands: arr(e.slash_commands).map(String),
    mcpServers: arr(e.mcp_servers).map((m) =>
      typeof m === "object" && m ? { name: String((m as { name?: unknown }).name), status: str((m as { status?: unknown }).status) ?? undefined } : { name: String(m) },
    ),
    plugins: arr(e.plugins).map((p) => {
      const o = (p ?? {}) as Record<string, unknown>;
      return { name: String(o.name), path: String(o.path), ...(typeof o.source === "string" ? { source: o.source } : {}) };
    }),
    agents: arr(e.agents).map(String),
    model: str(e.model),
    permissionMode: str(e.permissionMode),
    cwd: str(e.cwd),
    apiKeySource: str(e.apiKeySource),
    claudeCodeVersion: str(e.claude_code_version),
    outputStyle: str(e.output_style),
    additionalDirectories: arr(e.additional_directories).map(String),
    sandboxEnabled: typeof e.sandbox_enabled === "boolean" ? e.sandbox_enabled : null,
  };
}

export interface InventoryVerdict {
  verdict: "match" | "mismatch";
  mismatches: string[];
  allowlistedResiduals: Residual[];
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

export function verifyInventory(exp: ExpectedInventory, obs: ObservedInventory, residuals: Residual[] = RESIDUALS): InventoryVerdict {
  const m: string[] = [];
  const used: Residual[] = [];
  const allowed = (kind: Residual["kind"], name: string) => {
    const r = residuals.find((x) => x.kind === kind && x.name === name && x.routes.includes(exp.route));
    if (r && !used.includes(r)) used.push(r);
    return !!r;
  };

  if (obs.model !== exp.model) m.push(`model: expected ${exp.model}, harness reports ${obs.model}`);
  if (obs.permissionMode !== exp.permissionMode) m.push(`permissionMode: expected ${exp.permissionMode}, harness reports ${obs.permissionMode}`);
  if (obs.cwd !== exp.cwd) m.push(`cwd: expected ${exp.cwd}, harness reports ${obs.cwd}`);
  if (obs.claudeCodeVersion !== exp.harnessVersion) {
    m.push(`claude_code_version: --version said ${exp.harnessVersion}, the session reports ${obs.claudeCodeVersion} (binary changed under the launch)`);
  }
  if (obs.apiKeySource !== "none") m.push(`apiKeySource: expected "none" (subscription OAuth on fd), harness reports ${obs.apiKeySource}`);
  if (obs.outputStyle !== null && obs.outputStyle !== "default") m.push(`output_style: expected default, harness reports ${obs.outputStyle}`);
  if (obs.additionalDirectories.length) m.push(`additional_directories: expected none, got ${obs.additionalDirectories.join(", ")}`);
  const expTools = exp.tools.filter((t) => !routeRemovesTool(exp.route, t));
  if (!sameSet(obs.tools, expTools)) {
    const extra = obs.tools.filter((t) => !expTools.includes(t));
    const missing = expTools.filter((t) => !obs.tools.includes(t));
    m.push(`tools: unexpected [${extra.join(", ")}], missing [${missing.join(", ")}]`);
  }

  for (const s of obs.skills) if (!exp.skills.includes(s) && !allowed("skill", s)) m.push(`skill not admitted by this arm: ${s}`);
  for (const s of exp.skills) if (!obs.skills.includes(s)) m.push(`admitted skill missing from the session: ${s}`);

  for (const c of obs.slashCommands) {
    if (exp.skills.includes(c) || obs.skills.includes(c)) continue; // a listed skill is also a command; skills are checked above
    if (!allowed("slash_command", c)) m.push(`slash command not expected for this arm: ${c}`);
  }

  for (const p of obs.plugins) {
    const ours = exp.plugins.find((x) => x.name === p.name && x.path === p.path);
    if (ours) continue;
    if (p.path === "builtin" && allowed("plugin", p.name)) continue;
    m.push(`plugin not expected for this arm: ${p.name} (${p.path})`);
  }
  for (const p of exp.plugins) if (!obs.plugins.some((x) => x.name === p.name && x.path === p.path)) m.push(`mounted plugin missing: ${p.name}`);

  const mcpNames = obs.mcpServers.map((s) => s.name);
  for (const s of mcpNames) if (!exp.mcpServers.includes(s)) m.push(`MCP server not admitted by this arm: ${s}`);
  for (const s of exp.mcpServers) if (!mcpNames.includes(s)) m.push(`admitted MCP server missing: ${s}`);

  for (const a of obs.agents) if (!allowed("agent", a)) m.push(`subagent not expected (planted agent definition?): ${a}`);

  return { verdict: m.length ? "mismatch" : "match", mismatches: m, allowlistedResiduals: used };
}

/** Skill tool_use events in a finished stream that invoked a NON-admitted
 * (residual) skill. Such a trial ran on an unclean surface. */
export function residualInvocations(streamLines: string[], residualNames: string[]): string[] {
  const hits: string[] = [];
  for (const line of streamLines) {
    if (!line.includes('"Skill"')) continue;
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type !== "assistant") continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type === "tool_use" && c.name === "Skill") {
        const name = String(c.input?.skill ?? c.input?.name ?? c.input?.command ?? "");
        if (residualNames.includes(name.replace(/^\//, ""))) hits.push(name);
      }
    }
  }
  return hits;
}

/** Any hook activity in the stream is contamination: no route admits hooks. */
export function isHookEvent(e: Record<string, unknown>): boolean {
  return e.type === "system" && typeof e.subtype === "string" && /hook/i.test(e.subtype);
}

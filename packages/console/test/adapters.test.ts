import { describe, it, expect, afterEach, vi } from "vitest";
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { ledgerState, agyState, jsonLines, readBounded, MAX_BYTES, unknownState } from "../src/reader.js";
import { harnessById, HARNESS_PATHS, buildConsoleView, renderConsoleText, renderStatusSegments, toPlain, recordSelection, describeStatus } from "../../status/src/index.js";
import { build } from "esbuild";
import { visibleWidth } from "@earendil-works/pi-tui";

// Exercise the owned typed source, not a potentially stale integration bundle.
// pi-tui stays host-provided in production; here its public exports are resolved
// explicitly because this in-memory test module has no package directory.
const built = await build({ entryPoints: [fileURLToPath(new URL("../extension/console.ts", import.meta.url))], bundle: true, write: false, format: "esm", platform: "node", external: ["@earendil-works/pi-tui"], plugins: [{ name: "pinned-host-version", setup(builder) {
  builder.onResolve({ filter: /^@earendil-works\/pi-coding-agent$/ }, () => ({ path: "host-version", namespace: "test-pi" }));
  builder.onLoad({ filter: /.*/, namespace: "test-pi" }, () => ({ contents: 'export const VERSION = "1.1.0";', loader: "js" }));
} }] });
const code = built.outputFiles![0]!.text.replaceAll('"@earendil-works/pi-tui"', JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve("@earendil-works/pi-tui")).href));
const { default: consolePi } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

const dirs: string[] = [];
const temp = () => { const path = mkdtempSync(join(tmpdir(), "console-test-")); dirs.push(path); return path; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const result = { query: "synthetic", surface: "any", summoned: [{ id: "synthetic", name: "Synthetic Skill", path: resolve("/synthetic/skill") }], previewed: [], noMatch: null };

describe("bounded, exact-session readers", () => {
  it("does not confuse unknown with zero", () => {
    expect(unknownState().status.skills).toBeNull();
    const cli = fileURLToPath(new URL("../../../plugins/skill-heaven-console-codex/scripts/heaven.mjs", import.meta.url));
    const run = spawnSync(process.execPath, [cli, "--host", "codex"], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain("Supply the sessionRoot");
    expect(run.stdout.trim().split("\n")).toHaveLength(8);
    expect(run.stdout).toContain("? skills");
    expect(run.stdout).not.toContain("pending recon");
  });
  it("reports only the explicit engine ledger and labels reads unknown", () => {
    const root = temp();
    writeFileSync(join(root, "session.json"), JSON.stringify({ skills: result.summoned }));
    writeFileSync(join(root, "summon-log.jsonl"), JSON.stringify({ query: "synthetic", surface: "any", chosen: [{ id: "synthetic" }] }) + "\n");
    const state = ledgerState(root);
    expect(state.entries).toHaveLength(1);
    expect(state.status.skills).toBe(1);
    expect(state.entries[0]!.via).toBe("ledger");
    expect(state.entries[0]!.event.kind === "summoned" && state.entries[0]!.event.skills[0]!.stage).toBe("read-unobserved");
    for (const id of ["codex", "hermes", "grok", "agy"] as const) {
      const text = renderConsoleText(buildConsoleView(state, harnessById(id)), { details: true });
      for (const title of ["Status", "Lens", "Session", "Scope", "Flow", "Trust"]) expect(text).toContain(`── ${title}`);
      expect(text).toContain("read not observed");
    }
  });
  it("bounds files and rejects incomplete final rows rather than silently undercounting", () => {
    expect(() => jsonLines('{"a":1}\n{')).toThrow("incomplete source");
    expect(() => jsonLines('{bad}\n{}')).toThrow();
    const path = join(temp(), "large");
    writeFileSync(path, Buffer.alloc(MAX_BYTES + 1));
    expect(() => readBounded(path)).toThrow("bound");
    const root = temp();
    writeFileSync(join(root, "session.json"), JSON.stringify({ skills: result.summoned }));
    writeFileSync(join(root, "summon-log.jsonl"), '{"chosen":[]}\n{partial');
    expect(() => ledgerState(root)).toThrow("incomplete source");
    const cli = fileURLToPath(new URL("../../../plugins/skill-heaven-console-codex/scripts/heaven.mjs", import.meta.url));
    const run = spawnSync(process.execPath, [cli, "--host", "codex", "--session-root", root], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stdout).not.toContain("skills");
  });
  const transcript = (rows: unknown[]) => {
    const root = temp(); const logs = join(root, ".system_generated", "logs"); mkdirSync(logs, { recursive: true });
    const path = join(logs, "transcript_full.jsonl"); writeFileSync(path, rows.map(x => JSON.stringify(x)).join("\n")); return { root, path };
  };
  const summon = { type: "PLANNER_RESPONSE", tool_calls: [{ name: "call_mcp_tool", args: { ServerName: "skill-heaven_skill-summon", ToolName: "summon", Arguments: { query: "synthetic" } } }] };
  const read = { type: "PLANNER_RESPONSE", tool_calls: [{ name: "view_file", args: { AbsolutePath: resolve("/synthetic/skill/SKILL.md") } }] };
  it("requires an exact Agy tool and successful read result", () => {
    const { path } = transcript([summon, { type: "GENERIC", status: "DONE", content: JSON.stringify(result) }, read, { type: "VIEW_FILE", status: "FAILED", content: "error" }]);
    let state = agyState(path);
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]!.event.kind === "summoned" && state.entries[0]!.event.skills[0]!.stage).toBe("materialized");
    writeFileSync(path, [summon, { type: "GENERIC", status: "DONE", content: JSON.stringify(result) }, read, { type: "VIEW_FILE", status: "DONE", content: "synthetic body" }].map(x => JSON.stringify(x)).join("\n"));
    state = agyState(path);
    expect(state.entries[0]!.readBy).toEqual(["main agent"]);
    expect(renderConsoleText(buildConsoleView(state, harnessById("agy")))).not.toContain("synthetic body");
  });
  it("rejects external/symlinked result files instead of reading another conversation", () => {
    const { root, path } = transcript([]); const steps = join(root, ".system_generated", "steps"); mkdirSync(join(steps, "4"), { recursive: true });
    const outside = join(temp(), "private"); writeFileSync(outside, JSON.stringify(result));
    const target = join(steps, "4", "output.txt"); symlinkSync(outside, target);
    writeFileSync(path, [summon, { type: "GENERIC", status: "DONE", content: "saved to: " + pathToFileURL(target).href }].map(x => JSON.stringify(x)).join("\n"));
    expect(() => agyState(path)).toThrow("escapes");
  });

  it("consumes optional exact campaign/status.json and renders reported progress without inferring success", () => {
    const root = temp();
    writeFileSync(join(root, "session.json"), JSON.stringify({ skills: result.summoned }));
    writeFileSync(join(root, "summon-log.jsonl"), JSON.stringify({ query: "synthetic", surface: "any", chosen: [{ id: "synthetic" }] }) + "\n");
    const noCampaign = ledgerState(root);
    expect(noCampaign.status.controller).toEqual({ kind: "not-selected" });
    expect(noCampaign.status.reading).toEqual({ kind: "native", source: "no-launcher" });
    expect(noCampaign.status.skills).toBe(1);
    expect(noCampaign.status.summons).toBe(1);

    mkdirSync(join(root, "campaign"), { recursive: true });
    writeFileSync(
      join(root, "campaign", "status.json"),
      JSON.stringify({
        schema: "skill-heaven/controller-status/v1",
        state: "CONVERGENCE",
        effective: "low",
        progress: { completed: 2, total: 5 },
      }),
    );
    const withCampaign = ledgerState(root);
    expect(withCampaign.status.skills).toBe(1);
    expect(withCampaign.status.summons).toBe(1);
    expect(withCampaign.status.reading).toEqual({ kind: "native", source: "no-launcher" });
    expect(withCampaign.selectedFrom).toBeNull();
    expect(withCampaign.status.controller).toEqual({
      kind: "reported",
      source: "campaign",
      state: "CONVERGENCE",
      effective: "low",
      progress: { completed: 2, total: 5 },
    });
    const rendered = toPlain(renderStatusSegments(withCampaign.status, "full"));
    expect(rendered).toBe("◇ entropy ‹‹ [NATIVE] ›› · 1 skill / 1 summon · CONVERGENCE · now LOW ‹ · 2/5 · +Synthetic Skill");
    expect(describeStatus(withCampaign.status)).toContain("Reported campaign status: convergence, working at low (2/5).");
    const consoleText = renderConsoleText(buildConsoleView(withCampaign, harnessById("codex")), { details: true });
    expect(consoleText).toContain("CONVERGENCE · now LOW ‹ · 2/5");
    expect(consoleText).not.toContain("[ULTRA]");
    expect(consoleText).not.toContain("rung ULTRA");
    expect(consoleText).toContain("campaign        CONVERGENCE · now LOW · 2/5  reported");
  });

  it("fails closed on malformed campaign/status.json while preserving no-campaign counters", () => {
    for (const payload of [
      "{malformed",
      JSON.stringify({ schema: "skill-heaven/controller-status@0", state: "CONVERGENCE", progress: { completed: 1, total: 2 } }),
      JSON.stringify({ schema: "skill-heaven/controller-status/v1", state: "RECON", extra: true }),
      JSON.stringify({ schema: "skill-heaven/controller-status/v1", state: "EXECUTING", progress: { completed: 5, total: 2 } }),
    ]) {
      const root = temp();
      writeFileSync(join(root, "session.json"), JSON.stringify({ skills: result.summoned }));
      writeFileSync(join(root, "summon-log.jsonl"), JSON.stringify({ query: "synthetic", surface: "any", chosen: [{ id: "synthetic" }] }) + "\n");
      mkdirSync(join(root, "campaign"), { recursive: true });
      writeFileSync(join(root, "campaign", "status.json"), payload);

      const state = ledgerState(root);
      expect(state.status.controller).toEqual({ kind: "not-selected" });
      expect(state.status.reading).toEqual({ kind: "native", source: "no-launcher" });
      expect(state.status.skills).toBe(1);
      expect(state.status.summons).toBe(1);
    }
  });

  it("bounds campaign/status.json reads and rejects symlink escapes", () => {
    const rootLarge = temp();
    writeFileSync(join(rootLarge, "session.json"), JSON.stringify({ skills: result.summoned }));
    writeFileSync(join(rootLarge, "summon-log.jsonl"), "");
    mkdirSync(join(rootLarge, "campaign"), { recursive: true });
    writeFileSync(join(rootLarge, "campaign", "status.json"), Buffer.alloc(MAX_BYTES + 1));
    expect(() => ledgerState(rootLarge)).toThrow("bound");

    const rootFileEscape = temp();
    writeFileSync(join(rootFileEscape, "session.json"), JSON.stringify({ skills: result.summoned }));
    writeFileSync(join(rootFileEscape, "summon-log.jsonl"), "");
    mkdirSync(join(rootFileEscape, "campaign"), { recursive: true });
    const outside = join(temp(), "outside.json");
    writeFileSync(outside, JSON.stringify({ schema: "skill-heaven/controller-status/v1", state: "RECON" }));
    symlinkSync(outside, join(rootFileEscape, "campaign", "status.json"));
    expect(() => ledgerState(rootFileEscape)).toThrow("escapes");

    const rootDirEscape = temp();
    writeFileSync(join(rootDirEscape, "session.json"), JSON.stringify({ skills: result.summoned }));
    writeFileSync(join(rootDirEscape, "summon-log.jsonl"), "");
    const outsideDir = temp();
    writeFileSync(join(outsideDir, "status.json"), JSON.stringify({ schema: "skill-heaven/controller-status/v1", state: "RECON" }));
    symlinkSync(outsideDir, join(rootDirEscape, "campaign"));
    expect(() => ledgerState(rootDirEscape)).toThrow("escapes");
  });

  it("renders RECON/progress in a fresh no-summon session without summon-log.jsonl and reports summons as unknown (F9)", () => {
    const root = temp();
    writeFileSync(join(root, "session.json"), JSON.stringify({ skills: [] }));
    mkdirSync(join(root, "campaign"), { recursive: true });
    writeFileSync(
      join(root, "campaign", "status.json"),
      JSON.stringify({
        schema: "skill-heaven/controller-status/v1",
        state: "RECON",
        progress: { completed: 0, total: 3 },
      }),
    );

    const state = ledgerState(root);
    expect(state.entries).toEqual([]);
    expect(state.selectedFrom).toBeNull();
    expect(state.status.skills).toBe(0);
    expect(state.status.summons).toBeNull();
    expect(state.status.lastArrival).toBeNull();
    expect(state.status.reading).toEqual({ kind: "native", source: "no-launcher" });
    expect(state.status.controller).toEqual({
      kind: "reported",
      source: "campaign",
      state: "RECON",
      progress: { completed: 0, total: 3 },
    });
    expect(toPlain(renderStatusSegments(state.status, "full"))).toBe(
      "◇ entropy ‹‹ [NATIVE] ›› · 0 skills · RECON · 0/3",
    );
    const consoleText = renderConsoleText(buildConsoleView(state, harnessById("codex")), { details: true });
    expect(consoleText).toContain("RECON · 0/3");
    expect(consoleText).not.toContain("[ULTRA]");
  });

  it("reports summon count as unknown when campaign status is valid, session.json is nonempty, and summon-log.jsonl is missing (F9)", () => {
    const root = temp();
    writeFileSync(join(root, "session.json"), JSON.stringify({ skills: result.summoned }));
    mkdirSync(join(root, "campaign"), { recursive: true });
    writeFileSync(
      join(root, "campaign", "status.json"),
      JSON.stringify({
        schema: "skill-heaven/controller-status/v1",
        state: "RECON",
        progress: { completed: 0, total: 3 },
      }),
    );

    const state = ledgerState(root);
    expect(state.entries).toEqual([]);
    expect(state.summonLog).toBe("unavailable");
    expect(state.status.skills).toBe(1);
    expect(state.status.summons).toBeNull();
    expect(state.status.controller).toEqual({
      kind: "reported",
      source: "campaign",
      state: "RECON",
      progress: { completed: 0, total: 3 },
    });
    const rendered = toPlain(renderStatusSegments(state.status, "full"));
    expect(rendered).toBe("◇ entropy ‹‹ [NATIVE] ›› · 1 skill · RECON · 0/3");
    expect(rendered).not.toContain("0 summons");
    const missingBrief = renderConsoleText(buildConsoleView(state, harnessById("codex")), { details: false });
    expect(missingBrief).toContain("Session · summon log unavailable (count unknown)");
    const missingFull = renderConsoleText(buildConsoleView(state, harnessById("codex")), { details: true });
    expect(missingFull).toContain("Summon log unavailable — summon count unknown.");
    expect(missingFull).not.toContain("Nothing summoned yet");
    expect(missingFull).toContain("summons unknown");
    expect(missingFull).not.toContain("0 summons");
    expect(missingFull).toContain("RECON · 0/3");
    expect(missingFull).not.toContain("[ULTRA]");

    // When an empty summon-log.jsonl IS present on disk, 0 summons and empty-session wording are reported.
    writeFileSync(join(root, "summon-log.jsonl"), "");
    const withEmptyLog = ledgerState(root);
    expect(withEmptyLog.summonLog).toBe("available");
    expect(withEmptyLog.status.summons).toBe(0);
    expect(toPlain(renderStatusSegments(withEmptyLog.status, "full"))).toBe(
      "◇ entropy ‹‹ [NATIVE] ›› · 1 skill / 0 summons · RECON · 0/3",
    );
    const emptyFull = renderConsoleText(buildConsoleView(withEmptyLog, harnessById("codex")), { details: true });
    expect(emptyFull).toContain("Nothing summoned yet");
    expect(emptyFull).toContain("0 summons");
  });

  it("terminal or stale reported campaign does not force Ultra or overwrite reading/source or command selection", () => {
    for (const terminalState of ["STOP", "CLOSE", "FAILED_SAFE"] as const) {
      const root = temp();
      writeFileSync(join(root, "session.json"), JSON.stringify({ skills: result.summoned }));
      writeFileSync(join(root, "summon-log.jsonl"), JSON.stringify({ query: "synthetic", surface: "any", chosen: [{ id: "synthetic" }] }) + "\n");
      mkdirSync(join(root, "campaign"), { recursive: true });
      writeFileSync(
        join(root, "campaign", "status.json"),
        JSON.stringify({
          schema: "skill-heaven/controller-status/v1",
          state: terminalState,
          progress: { completed: 2, total: 5 },
        }),
      );

      const state = ledgerState(root);
      expect(state.status.reading).toEqual({ kind: "native", source: "no-launcher" });
      expect(state.selectedFrom).toBeNull();
      expect(state.status.controller).toEqual({
        kind: "reported",
        source: "campaign",
        state: terminalState,
        progress: { completed: 2, total: 5 },
      });
      const rendered = toPlain(renderStatusSegments(state.status, "full"));
      expect(rendered).toBe(`◇ entropy ‹‹ [NATIVE] ›› · 1 skill / 1 summon · ${terminalState} · 2/5 · +Synthetic Skill`);
      expect(rendered).not.toContain("[ULTRA]");

      const selected = recordSelection(state, { kind: "selected", rung: "low", source: "observed-command" }, "/skill-heaven low");
      expect(selected.status.reading).toEqual({ kind: "selected", rung: "low", source: "observed-command" });
      expect(selected.selectedFrom).toBe("/skill-heaven low");
      expect(selected.status.controller).toEqual({
        kind: "reported",
        source: "campaign",
        state: terminalState,
        progress: { completed: 2, total: 5 },
      });
      expect(toPlain(renderStatusSegments(selected.status, "full"))).toBe(
        `◇ entropy ‹‹ [LOW] ›› · 1 skill / 1 summon · ${terminalState} · 2/5 · +Synthetic Skill`,
      );
    }
  });

  it("preserves ENOENT when neither campaign nor log exists and never suppresses log errors", () => {
    const rootMissing = temp();
    writeFileSync(join(rootMissing, "session.json"), JSON.stringify({ skills: [] }));
    expect(() => ledgerState(rootMissing)).toThrow(/ENOENT/);

    const rootMalformedCampaign = temp();
    writeFileSync(join(rootMalformedCampaign, "session.json"), JSON.stringify({ skills: [] }));
    mkdirSync(join(rootMalformedCampaign, "campaign"), { recursive: true });
    writeFileSync(join(rootMalformedCampaign, "campaign", "status.json"), "{malformed");
    expect(() => ledgerState(rootMalformedCampaign)).toThrow(/ENOENT/);

    const validCampaign = JSON.stringify({ schema: "skill-heaven/controller-status/v1", state: "RECON" });

    const rootMalformedLog = temp();
    writeFileSync(join(rootMalformedLog, "session.json"), JSON.stringify({ skills: [] }));
    mkdirSync(join(rootMalformedLog, "campaign"), { recursive: true });
    writeFileSync(join(rootMalformedLog, "campaign", "status.json"), validCampaign);
    writeFileSync(join(rootMalformedLog, "summon-log.jsonl"), "{partial");
    expect(() => ledgerState(rootMalformedLog)).toThrow("incomplete source");

    const rootOversizedLog = temp();
    writeFileSync(join(rootOversizedLog, "session.json"), JSON.stringify({ skills: [] }));
    mkdirSync(join(rootOversizedLog, "campaign"), { recursive: true });
    writeFileSync(join(rootOversizedLog, "campaign", "status.json"), validCampaign);
    writeFileSync(join(rootOversizedLog, "summon-log.jsonl"), Buffer.alloc(MAX_BYTES + 1));
    expect(() => ledgerState(rootOversizedLog)).toThrow("bound");

    const rootSymlinkLog = temp();
    writeFileSync(join(rootSymlinkLog, "session.json"), JSON.stringify({ skills: [] }));
    mkdirSync(join(rootSymlinkLog, "campaign"), { recursive: true });
    writeFileSync(join(rootSymlinkLog, "campaign", "status.json"), validCampaign);
    const outsideLog = join(temp(), "outside-log.jsonl");
    writeFileSync(outsideLog, "");
    symlinkSync(outsideLog, join(rootSymlinkLog, "summon-log.jsonl"));
    expect(() => ledgerState(rootSymlinkLog)).toThrow("escapes");
  });
});

function piFixture() {
  const handlers: Record<string, Function> = {}; const commands: Record<string, any> = {};
  const statuses: any[] = [], widgets: any[] = [], drafts: string[] = [], overlays: any[] = [], notices: string[] = [];
  const tui = { terminal: { rows: 40, columns: 80 }, renders: 0, requestRender() { this.renders++; } };
  const theme = { fg: (_role: string, text: string) => `\x1b[36m${text}\x1b[0m` };
  const ui = {
    setStatus: (...args: any[]) => statuses.push(args), setWidget: (...args: any[]) => widgets.push(args), notify: (text: string) => notices.push(text), setEditorText: (text: string) => drafts.push(text),
    custom: (factory: Function, options: any) => new Promise<void>(resolve => {
      const overlay: any = { options, disposed: false, completions: 0 };
      overlay.component = factory(tui, theme, {}, () => { overlay.completions++; overlay.component.dispose(); overlay.disposed = true; resolve(); });
      overlays.push(overlay);
    }),
  };
  let listener: Function | undefined;
  const api: any = { getAllTools: () => [], on: (name: string, cb: Function) => { handlers[name] = cb; }, registerCommand: (name: string, c: any) => { commands[name] = c; }, events: { emit: (channel: string, req: any) => listener?.(channel, req) } };
  const ctx: any = { hasUI: true, mode: "tui", cwd: "/synthetic", ui, sessionManager: { getBranch: () => [] } };
  consolePi(api); handlers.session_start!(null, ctx);
  return { api, handlers, commands, ctx, statuses, widgets, drafts, tui, theme, overlays, notices, listen: (cb: Function) => { listener = cb; } };
}
function widgetText(f: ReturnType<typeof piFixture>): string {
  const value = f.widgets.at(-1)?.[1];
  if (!value) return "";
  return (typeof value === "function" ? value(f.tui, f.theme).render(f.tui.terminal.columns) : value).join("\n");
}
function openPane(f: ReturnType<typeof piFixture>, command: string) {
  const pending = f.commands.heaven.handler(command, f.ctx);
  const overlay = f.overlays.at(-1)!;
  const render = () => overlay.component.render(f.tui.terminal.columns);
  render();
  return { pending, overlay, render, text: () => render().join("\n"), close: async () => { overlay.component.handleInput("\x1b"); await pending; } };
}
describe("separate Pi extension", () => {
  it("owns only its status key; drafts without any direct Core call and fills only explicitly", async () => {
    const f = piFixture(); let requests = 0;
    f.listen(() => { requests++; throw new Error("Tool policy must not be bypassed"); });
    await f.commands.lens.handler("synthetic", f.ctx);
    expect(requests).toBe(0); expect(f.drafts).toEqual([]);
    expect(widgetText(f)).toContain("no result observed");
    expect(widgetText(f)).not.toMatch(/"preview"|JSON arguments|approval path|Nothing materialized/);
    await f.commands.heaven.handler("fill", f.ctx);
    expect(f.drafts[0]).toContain('"preview":true');
    // Only a normal host tool result can turn the draft into a real preview.
    f.handlers.tool_result({ toolName: "summon", details: { ...result, summoned: [], previewed: result.summoned }, input: { preview: true } }, f.ctx);
    await f.commands.heaven.handler("fill", f.ctx);
    expect(f.drafts.at(-1)).toBe("/summon Synthetic Skill");
    expect(f.statuses.every(args => args[0] === "skill-heaven-console")).toBe(true);
    expect(f.statuses.at(-1)[1]).toContain("0 skills");
    expect(widgetText(f)).not.toContain("no result observed");
    f.handlers.session_shutdown(null, f.ctx);
    expect(f.statuses.at(-1)).toEqual(["skill-heaven-console", undefined]);
  });
  it("ordinary summon/read/rung updates paint only one compact status line and never open or update widgets/panes", async () => {
    const f = piFixture(); f.widgets.splice(0);
    const update = () => {
      f.handlers.tool_result({ toolName: "summon", details: result, input: {} }, f.ctx);
      f.handlers.tool_result({ toolName: "read", isError: false, input: { path: "/synthetic/skill/SKILL.md" } }, f.ctx);
      f.handlers.input({ text: "/skill:skill-heaven-runtime-skill-heaven low" }, f.ctx);
    };
    update();
    expect(f.widgets).toEqual([]); expect(f.overlays).toEqual([]);
    expect(f.statuses.at(-1)[1]).toContain("1 skill");
    // Dormant paints clear the entry (undefined); every painted entry is one line.
    expect(f.statuses.every(args => args[1] === undefined || (typeof args[1] === "string" && !/[\r\n]/.test(args[1])))).toBe(true);
    // Even an explicitly requested band is not repainted by ordinary events.
    await f.commands.lens.handler("synthetic", f.ctx);
    const count = f.widgets.length; update(); expect(f.widgets).toHaveLength(count);
    await f.commands.heaven.handler("dismiss", f.ctx);
    const dismissed = f.widgets.length; update(); expect(f.widgets).toHaveLength(dismissed);
    f.handlers.session_tree(null, f.ctx);
    const reset = f.widgets.length; update(); expect(f.widgets).toHaveLength(reset);
    expect(f.overlays).toEqual([]); expect(f.drafts).toEqual([]);
  });
  it("decodes only the four exact own namespaced rung resources", () => {
    const f = piFixture(); const widgets = f.widgets.length;
    for (const [name, args, label] of [["skill-zero", "", "ZERO"], ["skill-heaven", " low", "LOW"], ["skill-hell", " high", "HIGH"], ["skill-ultra", "", "ULTRA"]]) {
      f.handlers.input({ text: `/skill:skill-heaven-runtime-${name}${args}` }, f.ctx);
      expect(f.statuses.at(-1)[1]).toContain(label);
    }
    const statuses = f.statuses.length;
    for (const text of ["/skill:skill-heaven low", "/other:skill-heaven low", "/skill:other-skill-heaven low", "/skill:skill-heaven-runtime-skill-heavenevil low", "/skill:skill-heaven-runtime-skill-heaven:other low", "/skill:skill-heaven-runtime-summon synthetic"]) {
      f.handlers.input({ text }, f.ctx);
      expect(f.statuses).toHaveLength(statuses);
    }
    expect(f.widgets).toHaveLength(widgets); expect(f.overlays).toEqual([]);
    f.handlers.input({ text: "/skill-heaven med" }, f.ctx);
    expect(f.statuses.at(-1)[1]).toContain("MED");
  });

  it("reads the rung from the text the Core adapter sends when skills are off (#363)", async () => {
    vi.doMock("typebox", () => ({ Type: new Proxy({}, { get: () => () => ({}) }) })); // Pi supplies it
    const { skillText } = await import(new URL("../../../plugins/skill-heaven/dev.skill-heaven.pi/skill-heaven.ts", import.meta.url).href);
    const text = (name: string, args = "") => skillText(name, `skill-heaven-runtime-${name}`, args) as string;
    const f = piFixture();
    for (const [name, args, label] of [["skill-zero", "", "ZERO"], ["skill-heaven", "med", "MED"], ["skill-hell", "xhigh", "XHIGH"], ["skill-hell", "", "HIGH"], ["skill-ultra", "", "ULTRA"]]) {
      f.handlers.input({ text: text(name!, args) }, f.ctx);
      expect(f.statuses.at(-1)[1], `${name} ${args}`).toContain(`[${label}]`);
    }
    const statuses = f.statuses.length;
    const hell = text("skill-hell", "high");
    for (const other of [text("summon", "x"), hell.replace("runtime-skill-hell", "runtime-skill-hellish"), hell.replace("skill-heaven-runtime-", ""), `quoted: ${hell}`, hell.replace("</skill>", ""), text("skill-hell", "nonsense")]) {
      f.handlers.input({ text: other }, f.ctx);
      expect(f.statuses, other.slice(0, 60)).toHaveLength(statuses);
    }
  });

  it("does not mark failed or proposed reads as in context; no lookalike summon", async () => {
    const f = piFixture();
    f.handlers.tool_result({ toolName: "evil_summon", details: result, input: {} }, f.ctx);
    // A lookalike neither counts nor wakes the dormant console.
    expect(f.statuses.at(-1)[1]).toBeUndefined();
    f.handlers.tool_result({ toolName: "summon", details: result, input: {} }, f.ctx);
    f.handlers.tool_result({ toolName: "read", isError: true, input: { path: "/synthetic/skill/SKILL.md" } }, f.ctx);
    f.handlers.tool_result({ toolName: "read", isError: false, input: { path: "/synthetic/skill/SKILL.md", limit: 1 } }, f.ctx);
    f.handlers.tool_result({ toolName: "read", isError: false, input: { path: "/synthetic/skill/SKILL.md" }, details: { truncation: { truncated: true } } }, f.ctx);
    const beforeRead = openPane(f, "inspect session");
    beforeRead.overlay.component.handleInput("\x1b[F");
    expect(beforeRead.text()).toMatch(/what entered\s+—\s+unknown/); await beforeRead.close();
    f.api.getAllTools = () => [{ name: "read", sourceInfo: { source: "builtin", path: "builtin:read" } }];
    f.handlers.tool_result({ toolName: "read", isError: false, input: { path: "/synthetic/skill/SKILL.md" }, content: [{ type: "text", text: "whole body" }], structuredContent: "whole body" }, f.ctx);
    const afterRead = openPane(f, "inspect session");
    afterRead.overlay.component.handleInput("\x1b[F");
    expect(afterRead.text()).toContain("body read"); await afterRead.close();
  });
  it("restores paired reads as unknown when execution-time provenance is unavailable", async () => {
    const f = piFixture();
    const call = (id: string, name: string, args: any) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } });
    const returned = (id: string, name: string, details: any, isError = false) => ({ type: "message", message: { role: "toolResult", toolCallId: id, toolName: name, details, isError } });
    f.ctx.sessionManager.getBranch = () => [call("s", "summon", { preview: false }), returned("s", "summon", result), call("r", "read", { path: "/synthetic/skill/SKILL.md" }), returned("r", "read", { truncation: { truncated: false } })];
    f.handlers.session_tree(null, f.ctx);
    const pane = openPane(f, "inspect session"); pane.overlay.component.handleInput("\x1b[F");
    expect(pane.text()).toMatch(/what entered\s+—\s+unknown/);
    expect(pane.text()).not.toContain("body read (in context)"); await pane.close();
    f.ctx.sessionManager.getBranch = () => [];
    f.handlers.session_tree(null, f.ctx);
    // A branch that never used Skill Heaven is dormant again: no status line.
    expect(f.statuses.at(-1)[1]).toBeUndefined();
  });
  it("stays dormant until Skill Heaven is used, then wakes on a summon, a rung command or a console command", async () => {
    const paintedNothing = (f: ReturnType<typeof piFixture>) => f.statuses.every(args => args[1] === undefined);
    const quiet = piFixture();
    quiet.handlers.tool_result({ toolName: "read", isError: false, input: { path: "/project/README.md" }, content: [{ type: "text", text: "x" }] }, quiet.ctx);
    quiet.handlers.tool_result({ toolName: "bash", isError: false, input: { command: "ls" } }, quiet.ctx);
    quiet.handlers.input({ text: "fix the failing test" }, quiet.ctx);
    quiet.handlers.session_tree(null, quiet.ctx);
    expect(paintedNothing(quiet)).toBe(true);
    // Start and branch change only ever clear the widget slot; nothing is shown.
    expect(quiet.widgets.every((args: any[]) => args[1] === undefined)).toBe(true);
    expect(quiet.overlays).toEqual([]);

    const summoned = piFixture();
    summoned.handlers.tool_result({ toolName: "summon", details: result, input: {} }, summoned.ctx);
    expect(summoned.statuses.at(-1)[1]).toContain("1 skill");

    const rung = piFixture();
    rung.handlers.input({ text: "/skill-hell high" }, rung.ctx);
    expect(rung.statuses.at(-1)[1]).toContain("HIGH");

    // Dismissing, or a usage error, is not using the console.
    const declined = piFixture();
    await declined.commands.heaven.handler("dismiss", declined.ctx);
    await declined.commands.heaven.handler("not-a-section", declined.ctx);
    expect(paintedNothing(declined)).toBe(true);

    const opened = piFixture();
    await opened.commands.heaven.handler("fill", opened.ctx);
    expect(opened.statuses.at(-1)[1]).toContain("0 skills");

    const resumed = piFixture();
    const call = { type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "s", name: "summon", arguments: {} }] } };
    const back = { type: "message", message: { role: "toolResult", toolCallId: "s", toolName: "summon", details: result, isError: false } };
    resumed.ctx.sessionManager.getBranch = () => [call, back];
    resumed.handlers.session_tree(null, resumed.ctx);
    expect(resumed.statuses.at(-1)[1]).toContain("1 skill");
  });
  it.each([undefined, null, {}, { truncation: {} }, { truncation: { truncated: false } }, { truncation: { truncated: true } }, { truncation: { truncated: false, firstLineExceedsLimit: true } }, { firstLineTooLong: true }])("fails closed for unknown/partial live and historical read metadata: %j", async details => {
    const f = piFixture();
    f.handlers.tool_result({ toolName: "summon", details: result, input: {} }, f.ctx);
    f.handlers.tool_result({ toolName: "read", isError: false, input: { path: "/synthetic/skill/SKILL.md" }, details, content: [{ type: "text", text: "a possibly bounded body" }], structuredContent: "a possibly bounded body" }, f.ctx);
    let pane = openPane(f, "inspect session"); pane.overlay.component.handleInput("\x1b[F");
    expect(pane.text()).not.toContain("body read (in context)");
    expect(pane.text()).toMatch(/what entered\s+—\s+unknown/);
    expect(pane.text()).not.toContain("body not read"); await pane.close();
    f.ctx.sessionManager.getBranch = () => [
      { type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "s", name: "summon", arguments: {} }, { type: "toolCall", id: "r", name: "read", arguments: { path: "/synthetic/skill/SKILL.md" } }] } },
      { type: "message", message: { role: "toolResult", toolCallId: "s", toolName: "summon", details: result } },
      { type: "message", message: { role: "toolResult", toolCallId: "r", toolName: "read", details, isError: false } },
    ];
    // Current builtin provenance cannot establish historical execution provenance.
    f.api.getAllTools = () => [{ name: "read", sourceInfo: { source: "builtin", path: "builtin:read" } }];
    f.handlers.session_tree(null, f.ctx);
    pane = openPane(f, "inspect session"); pane.overlay.component.handleInput("\x1b[F");
    expect(pane.text()).not.toContain("body read (in context)"); await pane.close();
  });
  it("accepts only a current pinned builtin's exact unbounded text result when it omits details", async () => {
    const f = piFixture();
    f.api.getAllTools = () => [{ name: "read", sourceInfo: { source: "builtin", path: "builtin:read" } }];
    f.handlers.tool_result({ toolName: "summon", details: result, input: {} }, f.ctx);
    const read = { toolName: "read", isError: false, input: { path: "/synthetic/skill/SKILL.md" }, details: undefined, content: [{ type: "text", text: "synthetic whole body" }], structuredContent: "mismatching body" };
    f.handlers.tool_result(read, f.ctx);
    let pane = openPane(f, "inspect session"); pane.overlay.component.handleInput("\x1b[F");
    expect(pane.text()).not.toContain("body read (in context)"); await pane.close();
    f.handlers.tool_result({ ...read, structuredContent: "synthetic whole body" }, f.ctx);
    pane = openPane(f, "inspect session"); pane.overlay.component.handleInput("\x1b[F");
    expect(pane.text()).toContain("body read (in context)"); await pane.close();
    f.handlers.tool_result({ ...read, details: { truncation: { truncated: true } } }, f.ctx);
    pane = openPane(f, "inspect session"); pane.overlay.component.handleInput("\x1b[F");
    expect(pane.text()).toContain("body read (in context)"); await pane.close();
  });
  it.each([[40, 80], [40, 40], [18, 28], [10, 5], [8, 40]])("bounds physical rows and columns at %s×%s, including resize and wide text", async (rows, columns) => {
    const f = piFixture(); f.tui.terminal.rows = rows; f.tui.terminal.columns = columns;
    await f.commands.lens.handler("漢字 emoji 👩‍💻 " + "x".repeat(100), f.ctx);
    expect(widgetText(f).split("\n").filter(Boolean).length).toBeLessThanOrEqual(2);
    expect(widgetText(f)).not.toContain('"query"');
    const pane = openPane(f, "inspect trust");
    for (const [r, c] of [[rows, columns], [12, 7], [40, 80]]) {
      f.tui.terminal.rows = r!; f.tui.terminal.columns = c!;
      pane.overlay.component.handleInput("\x1b[F");
      const output = pane.render();
      expect(output.length).toBeLessThanOrEqual(Math.max(0, r! - 8));
      for (const line of output) expect(visibleWidth(line)).toBeLessThanOrEqual(c!);
    }
    await pane.close();
    expect(pane.overlay.disposed).toBe(true); expect(pane.render()).toEqual([]);
  });
  it("navigates six scoped sections, toggles inspection and pages only inspected content", async () => {
    const f = piFixture(); const pane = openPane(f, "all");
    const initial = pane.text();
    expect(initial).toContain("1 Status");
    pane.overlay.component.handleInput("\x1b[6~"); expect(pane.text()).toBe(initial);
    pane.overlay.component.handleInput("\x1b[C"); expect(pane.text()).toContain("2 Lens");
    pane.overlay.component.handleInput("\x1b[D"); expect(pane.text()).toContain("1 Status");
    for (const [i, label] of ["Status", "Lens", "Session", "Scope", "Flow", "Trust"].entries()) {
      pane.overlay.component.handleInput(String(i + 1)); expect(pane.text()).toContain(`${i + 1} ${label}`);
    }
    pane.overlay.component.handleInput("i");
    expect(pane.text()).toContain("inspect");
    const top = pane.text();
    pane.overlay.component.handleInput("\x1b[6~"); expect(pane.text()).not.toBe(top);
    pane.overlay.component.handleInput("\x1b[F"); expect(pane.text()).toContain("It does not rate it");
    const end = pane.text(); pane.overlay.component.handleInput("\x1b[6~"); expect(pane.text()).toBe(end);
    pane.overlay.component.handleInput("\x1b[5~"); expect(pane.text()).not.toBe(end);
    pane.overlay.component.handleInput("\x1b[H"); expect(pane.text()).toBe(top);
    pane.overlay.component.handleInput("\x1b[B"); expect(pane.text()).not.toBe(top);
    pane.overlay.component.handleInput("i"); expect(pane.text()).toContain("summary");
    pane.overlay.component.handleInput("q"); await pane.pending;
    pane.overlay.component.handleInput("q"); expect(pane.overlay.completions).toBe(1);
    expect(f.drafts).toEqual([]);
  });
  it("keeps defaults concise and hides JSON, fallback recipes and capability diagnostics until scoped inspection", async () => {
    const f = piFixture();
    await f.commands.lens.handler("synthetic", f.ctx);
    for (const surface of ["status", "lens", "session", "scope", "flow", "trust"]) {
      const pane = openPane(f, surface);
      try {
        // At 80 columns: at most 8 body rows + title/nav/help (3 rows).
        expect(pane.render().length).toBeLessThanOrEqual(11);
        expect(pane.text()).not.toMatch(/JSON arguments|"preview":true|Call the existing|\bvia |pi (?:install|remove)|configured skill source|Saved .*API\/layout/);
      } finally { await pane.close(); }
    }
    const detail = openPane(f, "inspect lens");
    detail.overlay.component.handleInput("\x1b[F");
    expect(detail.text()).toContain('"preview":true');
    await detail.close();
    expect(f.drafts).toEqual([]);
  });

  it("cleans up only the owned pane/widget/status on dismiss, branch change and removal", async () => {
    const f = piFixture();
    await f.commands.lens.handler("synthetic", f.ctx);
    let pane = openPane(f, "lens");
    await f.commands.heaven.handler("dismiss", f.ctx); await pane.pending;
    expect(pane.overlay.disposed).toBe(true); expect(widgetText(f)).toBe("");
    pane = openPane(f, "trust"); f.handlers.session_tree(null, f.ctx); await pane.pending;
    expect(pane.overlay.disposed).toBe(true);
    pane = openPane(f, "session"); f.handlers.session_shutdown(null, f.ctx); await pane.pending;
    expect(pane.overlay.disposed).toBe(true);
    expect(f.widgets.at(-1)).toEqual(["skill-heaven-console", undefined]);
    expect(f.statuses.at(-1)).toEqual(["skill-heaven-console", undefined]);
    expect(f.drafts).toEqual([]);
  });
  it("does not open terminal overlays in RPC/no-UI mode or accept unscoped inspection", async () => {
    const f = piFixture(); f.ctx.mode = "rpc";
    await f.commands.heaven.handler("trust", f.ctx);
    expect(f.overlays).toEqual([]); expect(f.notices.at(-1)).toContain("interactive terminal");
    f.ctx.mode = "tui";
    await f.commands.heaven.handler("inspect all", f.ctx);
    expect(f.overlays).toEqual([]);
    f.ctx.hasUI = false;
    await f.commands.heaven.handler("trust", f.ctx); await f.commands.lens.handler("synthetic", f.ctx);
    expect(f.overlays).toEqual([]); expect(f.drafts).toEqual([]);
  });

  it("works without Core without calling anything and clears drafts on branch change", async () => {
    const f = piFixture(); await f.commands.lens.handler("synthetic", f.ctx);
    expect(widgetText(f)).toContain("no result observed");
    f.handlers.session_tree(null, f.ctx);
    await f.commands.heaven.handler("fill", f.ctx);
    expect(f.drafts).toEqual([]);
    expect(f.statuses.at(-1)[1]).toContain("0 skills");
  });
});

describe("install safety and independently removable artifacts", () => {
  it("has argv for every known canonical step; paths occupy individual arguments", () => {
    for (const host of HARNESS_PATHS.filter(h => h.id !== "other")) {
      for (const piece of [host.core, host.consolePiece]) {
        if (!piece) continue;
        for (const step of [...piece.register, ...piece.update, ...piece.remove]) {
          expect(step.argv?.length).toBeGreaterThan(0);
          expect(step.argv!.some(arg => arg.includes("&&") || arg.includes("sh -c"))).toBe(false);
          for (const arg of step.argv!) {
            const expanded = arg.replaceAll("{{CONSOLE_DIR}}", "/candidate path/' ;evil").replaceAll("{{PLUGIN_DIR}}", "/core path").replaceAll("{{MARKETPLACE_DIR}}", "/market path");
            expect(typeof expanded).toBe("string"); // substitution must not split arguments
          }
        }
      }
      expect(host.console.surfaces.flow.level).toBe(host.id === "claude" ? "native" : "unsupported");
    }
    expect(harnessById("claude").core.register[0]!.argv!.at(-1)).toBe("{{MARKETPLACE_DIR}}");
  });
  it("declares no new MCP authority or private TUI patch; generated artifacts stay independent", () => {
    const pi = readFileSync(new URL("../extension/console.ts", import.meta.url), "utf8");
    for (const forbidden of ["sendUserMessage", "registerTool(", "spawn(", "registerMcpServer", "sendMessage(", "pi.events.emit"]) expect(pi).not.toContain(forbidden);
    const core = readFileSync(new URL("../../../plugins/skill-heaven/dev.skill-heaven.pi/skill-heaven.ts", import.meta.url), "utf8");
    expect(core).not.toContain("skill-heaven:preview-request");
    const hermes = readFileSync(new URL("../../../plugins/skill-heaven-console-hermes/__init__.py", import.meta.url), "utf8");
    expect(hermes).not.toContain("ctx.dispatch_tool(");
    expect(hermes).not.toContain("tools.registry");
    expect(hermes).toContain('"--preview-draft", query');
    for (const id of ["pi", "codex", "hermes", "grok", "agy"]) {
      const rel = id === "pi" ? "extensions/console.mjs" : "scripts/heaven.mjs";
      const bundle = readFileSync(new URL(`../../../plugins/skill-heaven-console-${id}/${rel}`, import.meta.url), "utf8");
      expect(bundle).toContain("GENERATED by scripts/build-console.mjs");
      expect(bundle).not.toContain("STATUS_FIXTURES");
    }
  });
});

describe("the Hermes console starts node from PATH", () => {
  const windows = process.platform === "win32";
  const python = (windows ? ["python", "python3"] : ["python3", "python"])
    .map((name) => spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }))
    .find((run) => run.status === 0)?.stdout.trim();
  const plugin = fileURLToPath(new URL("../../../plugins/skill-heaven-console-hermes/__init__.py", import.meta.url));
  const CALL = "import importlib.util as u, os, sys; sys.dont_write_bytecode = True; os.environ['PATH'] = sys.argv[2]; s = u.spec_from_file_location('console', sys.argv[1]); m = u.module_from_spec(s); s.loader.exec_module(m); sys.stdout.reconfigure(encoding='utf-8'); print(m._report(''))";
  /** `/heaven` in a folder that has a program of its own called node. */
  const heaven = (path: string) => {
    const project = temp();
    const file = join(project, windows ? "node.exe" : "node");
    if (windows) copyFileSync(join(process.env.SystemRoot!, "System32", "whoami.exe"), file);
    else writeFileSync(file, "#!/bin/sh\nexit 1\n");
    chmodSync(file, 0o755);
    const run = spawnSync(python!, ["-c", CALL, plugin, path], { cwd: project, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    return run.stdout;
  };

  it("finds a Python to test with", () => expect(python).toBeTruthy());
  it("and not from the current folder", () => {
    const real = dirname(process.execPath);
    for (const path of [`${delimiter}.${delimiter}${real}`, ...(windows ? [`"${real}"`] : [])]) expect(heaven(path), path).toContain("Skill Heaven · Hermes");
  });
  it("and says so when there is none", () => {
    for (const path of ["", ".", temp()]) expect(heaven(path)).toContain("node was not found on PATH");
  });
});

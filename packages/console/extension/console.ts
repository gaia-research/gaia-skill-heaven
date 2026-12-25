import { resolve } from "node:path";
import { VERSION, type ExtensionAPI, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, ScrollView, truncateToWidth, wrapTextWithAnsi, type Component, type TUI } from "@earendil-works/pi-tui";
import {
  initialConsoleState, wake, recordEvent, recordRead, recordSelection, structuredOf,
  eventFromSummonResult, selectionFromCommand, buildConsoleView, renderConsoleText,
  harnessById, CONSOLE_SURFACES, SURFACE_LABEL, type ConsoleSurface, type ConsoleView,
} from "../../status/src/index.js";

const KEY = "skill-heaven-console";
const projection = harnessById("pi");
const wholeReadInput = (input: Record<string, unknown>): boolean =>
  (input.offset === undefined || input.offset === 1) && input.limit === undefined;
const completeRead = (input: Record<string, unknown>, details: unknown, pinnedBuiltin = false): boolean => {
  if (!wholeReadInput(input)) return false;
  // Unknown/custom metadata (even a claimed truncation:false) is not proof.
  // Pi 1.1.0's builtin read omits details for complete text output; all native
  // bound/oversize outputs carry details. Require current builtin provenance
  // and exact public text output, never borrow it for historical results.
  return pinnedBuiltin && details === undefined;
};

// Uses the public Pi 1.1 TUI ScrollView API; older Full support is unverified.
// Presentation only: every fact/body comes from the shared ConsoleView painter.
// ScrollView owns offset clamping; this custom component paints its viewport,
// rather than relying on an overlay's maxHeight to discard unreachable lines.
export class ConsolePane implements Component {
  private section: number;
  private closed = false;
  private width = 1;
  private readonly scroll: ScrollView;
  private lines: string[] = [];
  constructor(private readonly tui: TUI, private readonly theme: Theme,
    private readonly view: () => ConsoleView, surface: ConsoleSurface,
    private readonly done: () => void, private details = false) {
    this.section = CONSOLE_SURFACES.indexOf(surface);
    this.scroll = new ScrollView({ render: () => this.lines, invalidate: () => {} }, { scrollbar: "hidden", overscroll: "contain" });
  }
  invalidate(): void {} // no cached theme strings or layout
  dispose(): void { this.closed = true; this.lines = []; }
  close(): void {
    if (this.closed) return;
    this.dispose(); this.done(); // ctx.ui.custom owns overlay disposal/focus restoration
  }
  handleInput(data: string): void {
    if (this.closed) return;
    if (matchesKey(data, Key.escape) || matchesKey(data, "q") || matchesKey(data, Key.ctrl("c"))) { this.close(); return; }
    // Render once to synchronize public terminal size/layout before paging.
    this.render(this.width);
    const numbered = (["1", "2", "3", "4", "5", "6"] as const).findIndex(key => matchesKey(data, key));
    let section = this.section;
    if (numbered >= 0) section = numbered;
    else if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) section = (section + 1) % CONSOLE_SURFACES.length;
    else if (matchesKey(data, Key.shift(Key.tab)) || matchesKey(data, Key.left)) section = (section + CONSOLE_SURFACES.length - 1) % CONSOLE_SURFACES.length;
    else if (matchesKey(data, "i")) { this.details = !this.details; this.scroll.scrollToStart(); }
    else if (this.details && matchesKey(data, Key.up)) this.scroll.scrollBy(-1);
    else if (this.details && matchesKey(data, Key.down)) this.scroll.scrollBy(1);
    else if (this.details && matchesKey(data, Key.pageUp)) this.scroll.scrollBy(-Math.max(1, this.scroll.viewportHeight - 1));
    else if (this.details && matchesKey(data, Key.pageDown)) this.scroll.scrollBy(Math.max(1, this.scroll.viewportHeight - 1));
    else if (this.details && matchesKey(data, Key.home)) this.scroll.scrollToStart();
    else if (this.details && matchesKey(data, Key.end)) this.scroll.scrollToEnd();
    else return;
    if (section !== this.section) { this.section = section; this.details = false; this.scroll.scrollToStart(); }
    this.invalidate(); this.tui.requestRender();
  }
  render(available: number): string[] {
    if (this.closed || available < 1 || this.tui.terminal.columns < 1) return [];
    const width = Math.max(1, Math.min(Math.floor(available), this.tui.terminal.columns));
    this.width = width;
    const rows = Math.max(0, this.tui.terminal.rows - 8);
    if (!rows) return [];
    const surface = CONSOLE_SURFACES[this.section]!;
    const title = `Skill Heaven · ${this.section + 1} ${SURFACE_LABEL[surface]} · ${this.details ? "inspect" : "summary"}`;
    const help = wrapTextWithAnsi(this.details
      ? "1–6/←→ section · i summary · ↑↓/PgUp/PgDn/Home/End scroll · Esc/q close"
      : "1–6/←→ section · i inspect · Esc/q close", width);
    const footerRows = Math.min(help.length, Math.max(0, rows - 2));
    const nav = CONSOLE_SURFACES.map((s, i) => `${i + 1} ${SURFACE_LABEL[s]}`).join(" · ");
    const top = [this.theme.fg("accent", truncateToWidth(title, width, "")),
      ...wrapTextWithAnsi(nav, width).map(line => this.theme.fg("muted", line))]
      .slice(0, Math.min(3, Math.max(1, rows - footerRows - 1)));
    const height = Math.max(1, Math.min(this.details ? rows : 8, rows - footerRows - top.length));
    // `details` belongs to the shared renderer contract. Never manufacture
    // diagnostic/summary semantics in this wrapper, only wrap/bound its lines.
    const opts = { surface, details: this.details };
    this.lines = wrapTextWithAnsi(renderConsoleText(this.view(), opts), width).map(line => truncateToWidth(line, width, ""));
    if (!this.details) this.lines = this.lines.slice(0, 8);
    this.scroll.updateLayout(this.lines.length, height, () => { if (!this.closed) this.tui.requestRender(); });
    const body = this.scroll.render(width).slice(this.details ? this.scroll.scrollTop : 0, (this.details ? this.scroll.scrollTop : 0) + height);
    return [...top, ...body,
      ...(footerRows ? help.slice(-footerRows).map(line => this.theme.fg("muted", truncateToWidth(line, width, ""))) : [])]
      .map(line => truncateToWidth(line, width, "")).slice(0, rows);
  }
}

export default function consolePi(pi: ExtensionAPI): void {
  let state = initialConsoleState();
  let bandRequested = false;
  let pane: ConsolePane | undefined;
  const closePane = () => { pane?.close(); pane = undefined; };
  const band = (ctx: ExtensionContext) => {
    if (!ctx.hasUI || !bandRequested) return;
    if (!buildConsoleView(state, projection).lens) { ctx.ui.setWidget(KEY, undefined); return; }
    // An already-requested band renders current state, never a stale draft.
    // Ordinary events still never register/open a widget or pane.
    ctx.ui.setWidget(KEY, (tui) => ({
      invalidate() {},
      render(width) {
        const lens = buildConsoleView(state, projection).lens;
        if (!lens) return [];
        const short = lens.lines.slice(0, 1).map(line => line.map(segment => segment.text).join(""));
        short.push("/heaven inspect lens · /heaven fill: prefill only");
        const columns = Math.max(1, Math.min(width, tui.terminal.columns));
        return short.map(line => truncateToWidth(line, columns)).slice(0, Math.min(2, Math.max(0, tui.terminal.rows - 8)));
      },
    }), { placement: "belowEditor" });
  };
  // Dormant until Skill Heaven is used (founder ruling, 2026-11-04): no status
  // line until a summon is observed (live or in the replayed branch), a rung
  // command is typed, or /heaven or /lens is used.
  const paint = (ctx: ExtensionContext) => {
    if (!ctx.hasUI) return;
    ctx.ui.setStatus(KEY, process.env.SKILL_HEAVEN_STATUS === "off" || !state.awake ? undefined : buildConsoleView(state, projection).status.compact);
  };
  // Reconstruct only the active branch; abandoned tree branches never enter this console.
  const rebuild = (ctx: ExtensionContext) => {
    closePane(); bandRequested = false; state = initialConsoleState();
    // Replay bounded branch tool results, without copying prompts or writing new transcript entries.
    const branch = ctx.sessionManager.getBranch();
    const window = branch.slice(-1000);
    // Match only exact tool-call metadata in this branch. Never retain prompt
    // bodies or discover transcripts. Read results alone do not identify a path.
    const calls = new Map<string, { name: string; path?: string; preview?: boolean }>();
    for (const entry of window) {
      if (entry.type !== "message" || entry.message.role !== "assistant") continue;
      for (const item of entry.message.content) {
        if (item.type !== "toolCall" || !["read", "summon"].includes(item.name)) continue;
        calls.set(item.id, { name: item.name, path: typeof item.arguments.path === "string" ? item.arguments.path : undefined, preview: item.arguments.preview === true });
      }
    }
    // Old results carry no execution-time builtin source/version provenance.
    // Do not apply today's builtin exception to historical missing metadata.
    const readsComplete = branch.length <= 1000 && !window.some(entry => {
      if (entry.type !== "message" || entry.message.role !== "toolResult" || entry.message.toolName !== "read") return false;
      const call = calls.get(entry.message.toolCallId);
      return !call?.path || !entry.message.isError;
    });
    for (const entry of window) {
      if (entry.type !== "message" || entry.message.role !== "toolResult") continue;
      const message = entry.message;
      if (message.toolName === "summon") {
        const structured = structuredOf(message.details);
        if (structured) state = recordEvent(state, eventFromSummonResult(structured, { preview: calls.get(message.toolCallId)?.preview }), null, "tool", { readObservable: readsComplete });
      } else if (message.toolName === "read" && !message.isError) {
        const call = calls.get(message.toolCallId);
        if (call?.name === "read" && call.path) state = recordRead(state, resolve(ctx.cwd, call.path), "main agent", false);
      }
    }
    if (branch.length > 1000) state.status = { ...state.status, skills: null, summons: null };
    paint(ctx);
    if (ctx.hasUI) ctx.ui.setWidget(KEY, undefined);
  };
  pi.on("session_start", (_e, ctx) => rebuild(ctx));
  pi.on("session_tree", (_e, ctx) => rebuild(ctx));
  pi.on("tool_result", (event, ctx) => {
    // Whole-name match: only the Core native tool, not another MCP server or a suffix match.
    if (event.toolName === "summon") {
      const structured = structuredOf(event.details) ?? structuredOf({ content: event.content });
      state = recordEvent(state, eventFromSummonResult(structured, { preview: event.input.preview === true }, event.isError ? { isError: true, text: "Core summon failed" } : undefined), null, "tool");
    } else if (!state.awake) {
      return; // dormant: a non-summon result is not this console's business yet
    } else if (event.toolName === "read" && !event.isError && typeof event.input.path === "string") {
      const complete = completeRead(event.input, event.details,
        VERSION === "1.1.0" && pi.getAllTools().some(tool => tool.name === "read" && tool.sourceInfo.source === "builtin" && tool.sourceInfo.path === "builtin:read") &&
        event.content.length === 1 && event.content[0]?.type === "text" && typeof event.structuredContent === "string" && event.structuredContent === event.content[0].text);
      state = recordRead(state, resolve(ctx.cwd, event.input.path), "main agent", complete);
    }
    paint(ctx);
  });
  pi.on("input", (event, ctx) => {
    // Decode only our four namespaced rung resources, with an exact name
    // boundary. Bare/global or lookalike skill resources remain user-owned.
    // With skills off the Core adapter sends the skill's text itself, arguments after it (#363).
    const own = /^\/skill:skill-heaven-runtime-(skill-zero|skill-heaven|skill-hell|skill-ultra)(?=\s|$)/.exec(event.text)
      ?? /^<skill name="skill-heaven-runtime-(skill-zero|skill-heaven|skill-hell|skill-ultra)" location="[^\n]*">\n[\s\S]*?\n<\/skill>(?=\n\n|$)/.exec(event.text);
    if (!own && !/^\/(skill-zero|skill-heaven|skill-hell|skill-ultra)(?=\s|$)/.test(event.text)) return;
    const typed = own ? `/${own[1]}${event.text.slice(own[0].length)}` : event.text;
    const reading = selectionFromCommand(typed);
    if (reading) { state = recordSelection(state, reading, typed); paint(ctx); }
  });
  const show = async (ctx: ExtensionContext, surface: ConsoleSurface | "all" = "all", details = false) => {
    if (ctx.mode !== "tui") { ctx.ui.notify("The scrollable /heaven pane requires interactive terminal mode.", "info"); return; }
    closePane();
    let opened: ConsolePane | undefined;
    try {
      await ctx.ui.custom<void>((tui, theme, _keys, done) => {
        opened = new ConsolePane(tui, theme, () => buildConsoleView(state, projection), surface === "all" ? "status" : surface, done, details);
        pane = opened;
        return opened;
      }, { overlay: true, overlayOptions: { anchor: "center", width: "100%", maxHeight: "100%" } });
    } finally { opened?.dispose(); if (pane === opened) pane = undefined; }
  };
  pi.registerCommand("heaven", {
    description: "Compact console; 1–6 sections, i inspect, Esc/q close; [all|status|lens|session|scope|flow|trust|inspect <section>|dismiss|fill]",
    handler: async (args, ctx) => {
      if (!ctx.hasUI) return;
      const sub = args.trim() || "all";
      const inspect = /^inspect (status|lens|session|scope|flow|trust)$/.exec(sub);
      const opens = sub === "fill" || inspect !== null || sub === "all" || CONSOLE_SURFACES.includes(sub as ConsoleSurface);
      // Opening the console is using it; dismissing it or a usage error is not.
      if (opens) { state = wake(state); paint(ctx); }
      if (sub === "dismiss") { closePane(); bandRequested = false; state = { ...state, band: null }; ctx.ui.setWidget(KEY, undefined); return; }
      if (sub === "fill") {
        const draft = buildConsoleView(state, projection).lens?.prefill;
        if (draft) ctx.ui.setEditorText(draft); // never sends a message
        return;
      }
      if (inspect) await show(ctx, inspect[1] as ConsoleSurface, true);
      else if (sub === "all" || CONSOLE_SURFACES.includes(sub as ConsoleSurface)) await show(ctx, sub as ConsoleSurface | "all");
      else ctx.ui.notify("Usage: /heaven [status|lens|session|scope|flow|trust|inspect <section>|dismiss|fill]", "info");
    },
  });
  pi.registerCommand("lens", {
    description: "Draft a preview handoff; /heaven fill prefills, you submit it",
    handler: async (args, ctx) => {
      const query = args.trim();
      if (!query || query.length > 4096 || !ctx.hasUI) return;
      // There is no public API to run a model tool through ALL host/extension
      // permission hooks from a command. Draft only: normal tool approval wins.
      bandRequested = true;
      state = { ...wake(state), band: { kind: "draft", query } };
      paint(ctx); band(ctx);
      // No Core call, event bridge, editor overwrite, prompt or materialization.
      // Human explicitly uses /heaven fill and presses Enter; tool_result observes it.
    },
  });
  pi.on("session_shutdown", (_e, ctx) => {
    closePane(); bandRequested = false;
    if (ctx.hasUI) { ctx.ui.setStatus(KEY, undefined); ctx.ui.setWidget(KEY, undefined); }
  });
}

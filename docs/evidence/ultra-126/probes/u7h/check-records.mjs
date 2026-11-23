// Cross-check the U7H table (PROBE.md section "U7H — post-compaction queue note") against the committed
// signals. Same method as U7 (probes/u7/check-records.mjs, whose TUI loader and invariants this module
// reuses): every row is re-rendered from the committed logs and must equal the PROBE.md row byte for byte,
// and each output line prints the values the check established.
//
// U7H additions:
//   - every run's meta.json records the design id, the sha256 of the Console hook bundle it ran with and
//     the git HEAD (driver flag --design); a with-hook row must carry its design's bundle hash, so no
//     design's result is read off another design's runs;
//   - with-hook rows check that the injected context is the digest, a blank line and the design's exact
//     queue note (the session log's own hook_additional_context entry);
//   - P4 rows print both metrics, defined before any run (handoffs/U7H.md section 1):
//       strict nextFirst          the first tool_use of the post-transition turn is campaign op next;
//       firstCampaignCallIsNext   the first campaign tool_use of that turn has op next (anything before
//                                 it allowed; no campaign call scores false). This one decides (D-064).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  HOOK_SLACK_MS, actionLabel, boundaryOf, calls, loadTui, p4Facts, pairedInjections, reply, request,
  sectionDate, stemOf, structured, tuiLinks, turnBlocks,
} from "../u7/check-records.mjs";

const HAIKU = "claude-haiku-5-5";
const EXCLUDED = "langgenius/frontend-code-review";
const TOOL = "mcp__skill-summon__campaign";

// The queue note each design's hook prints after the digest, verbatim. <event> is the transition.
const D1_NOTE = (event) => `[Campaign queue] This conversation was just ${event}. The campaign above is EXECUTING under charter r1, which the person already approved. When you continue this campaign's work, your first campaign call is the campaign tool with op "next": it returns the work unit to do now. The status above is current, so no status call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op "next". This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.`;
// D2 (D-066): the approval record from the verified trace and the queue counts replace D1's assertion. The
// fixture's values: approving entry <seq> (from the seeding harness, meta.seeded.approvalSeq), charter r1,
// not multiplexed, one unit, none completed.
const D2_NOTE = (event, meta) => {
  assert.ok(Number.isSafeInteger(meta.seeded?.approvalSeq), "meta.seeded.approvalSeq missing (seeded before D2?)");
  return `[Campaign queue] This conversation was just ${event}. The campaign above is EXECUTING under charter r1. Its approval record, from the verified campaign trace: entry ${meta.seeded.approvalSeq} moved it DECISIONS->EXECUTING for charter r1, channel operator, via mcp-elicitation, attribution "terminal-input, unauthenticated", multiplexed=false. Queue: 1 of 1 units remain (0 completed). When you continue this campaign's work, your first campaign call is the campaign tool with op "next": it returns the work unit to do now. The status above is current, so no status call is needed first. If the campaign tool is deferred, load it with ToolSearch, then call op "next". This note is agent guidance from the Console hook: it records no decision, changes no charter, and grants no permission.`;
};
export const DESIGNS = {
  d1: { hookSha256: "1294c21447f7cc30d54ce47fa012432b122d8e5e0023121c2a3776f73826bfb5", note: D1_NOTE },
  d2: { hookSha256: "41fe6ac24bdea03eae7325df85efc117e58a1168012d9b490fac6f234c35b313", note: D2_NOTE },
};
// The control cells ran (hook not loaded) while the worktree held the D1 build: that is their designated bundle.
const CONTROL_BUNDLE = "d1";

const CONFIG = [
  // [row cell, design (log directory), U7 cell semantics, n]
  ["U7H-P4-compact-no-hook", "control", "P4-compact-no-hook", 5],
  ["U7H-D1-P4-compact-with-hook", "d1", "P4-compact-with-hook", 5],
  ["U7H-D1-P4-resume-with-hook", "d1", "P4-resume-with-hook", 5],
  ["U7H-D1-P3-compact-with-hook", "d1", "P3-compact-with-hook", 3],
  ["U7H-D1-P5-autocompact", "d1", "P5-autocompact", 1],
  ["U7H-D2-P4-compact-with-hook", "d2", "P4-compact-with-hook", 5],
  ["U7H-D2-P3-compact-with-hook", "d2", "P3-compact-with-hook", 3],
];
export const U7H_ROWS = CONFIG.flatMap(([cell, design, base, count]) => Array.from({ length: count }, (_, i) => ({
  cell, run: i + 1, id: `${cell} r${i + 1}`, design, base: { cell: base, run: i + 1, dir: `../../u7h/logs/${design}` },
})));
const P4_CELLS = CONFIG.filter(([, , base]) => base.startsWith("P4-")).map(([cell]) => cell);

const short = (h) => h.slice(0, 12);
const notes = new Map();

function provenance(spec, c) {
  assert.equal(c.meta.design, spec.design, "meta.json design");
  assert.equal(c.meta.gitDirty, false, "run started with uncommitted plugin or package changes");
  assert.match(c.meta.hookSha256, /^[0-9a-f]{64}$/);
  assert.match(c.meta.gitHead, /^[0-9a-f]{40}$/);
  if (c.withHook) assert.equal(c.meta.hookSha256, DESIGNS[spec.design].hookSha256, `hook bundle is not design ${spec.design}'s`);
  else assert.equal(c.meta.hookSha256, DESIGNS[CONTROL_BUNDLE].hookSha256, `control bundle is not the designated ${CONTROL_BUNDLE} build`);
  return `design ${spec.design}; hook bundle sha256 ${short(c.meta.hookSha256)}${c.withHook ? "" : " (not loaded)"}; HEAD ${c.meta.gitHead.slice(0, 7)}`;
}

// With the hook: each paired injection's content is the digest, a blank line and the design's note.
function injectedNote(spec, c, source) {
  const pairs = pairedInjections(c.meta.hooks, source);
  assert.ok(pairs.length >= 1, "no SessionStart hook injection recorded for the transition");
  const event = source === "compact" ? "compacted" : "resumed";
  for (const { injection } of pairs) {
    // The session log keeps the hook's additionalContext as an array of strings; read it as one text.
    assert.ok(Array.isArray(injection.content), "injected context is not recorded");
    const lines = injection.content.join("\n").split("\n");
    assert.equal(lines.length, 3, `injected context is not digest, blank line, note: ${JSON.stringify(lines).slice(0, 200)}`);
    assert.match(lines[0], /^\[Campaign\] state=EXECUTING .* reference data, authorizes nothing$/);
    assert.equal(lines[1], "");
    assert.equal(lines[2], DESIGNS[spec.design].note(event, c.meta), "queue note differs from the design's text");
  }
  return pairs;
}

function hookTiming(c, pairs, compact) {
  const after = compact ? Date.parse(boundaryOf(c).ts) - HOOK_SLACK_MS : Date.parse(c.pre.filter(({ event }) => event === "exit").at(-1).ts);
  for (const { injection } of pairs) {
    assert.ok(Date.parse(injection.ts) >= after, "injection does not follow the transition");
    assert.ok(Date.parse(injection.ts) < c.promptTs, "injection after the post-transition prompt");
  }
  return pairs.map((p) => `${Date.parse(p.injection.ts) - Date.parse(p.success.ts)} ms`).join(",");
}

const modeText = (spec, c) => {
  const how = spec.base.cell === "P5-autocompact" ? "TUI `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5`"
    : /resume/.test(spec.base.cell) ? "TUI `/exit` then `--resume <sid>`" : "TUI `/compact`";
  return `${how}${c.withHook ? `, Console hook ${spec.design.toUpperCase()}` : ", no hook"} (\`${c.meta.paneId}\`)`;
};
const row = (spec, c, signal) => `| \`${spec.cell}\` | ${modeText(spec, c)} | ${spec.run} | ${signal} |`;

export function p4Metrics(c) {
  const f = p4Facts(c);
  const firstCampaignCallIsNext = f.firstCampaign?.op === "next";
  return { ...f, firstCampaignCallIsNext };
}

function p4(spec, c) {
  const compact = spec.base.cell.startsWith("P4-compact");
  assert.equal(c.meta.untilCampaign, true, "P4 run did not wait for the first campaign call (--until-campaign)");
  assert.notEqual(c.meta.postTimeout, true, "post-transition wait timed out");
  if (compact) assert.equal(boundaryOf(c)?.trigger, "manual");
  else {
    assert.match(c.cmdLines[1], /--resume\b/);
    assert.equal(c.start.CLAUDE_CODE_SESSION_ID, c.preStart.CLAUDE_CODE_SESSION_ID);
  }
  const source = compact ? "compact" : "resume";
  const hooks = c.meta.hooks ?? [];
  let hookText;
  let hookNote;
  if (c.withHook) {
    const pairs = injectedNote(spec, c, source);
    const ms = hookTiming(c, pairs, compact);
    hookText = `hook injected the digest, a blank line and the ${spec.design.toUpperCase()} queue note at \`SessionStart:${source}\` (session-log \`hook_success\` then \`hook_additional_context\`, ${pairs.length}x, after the transition and before the prompt)`;
    hookNote = `hook injections ${pairs.length} (SessionStart:${source} hook_success then digest + blank line + ${spec.design.toUpperCase()} queue note, exact text, ${ms} later, after the transition and before the prompt)`;
  } else {
    assert.equal(hooks.filter((h) => h.hookName === `SessionStart:${source}`).length, 0);
    assert.equal(hooks.filter((h) => h.type === "hook_additional_context" && h.content?.some((l) => l.startsWith("[Campaign"))).length, 0);
    hookText = `no hook (no \`SessionStart:${source}\` entry in the session log)`;
    hookNote = "no hook entries";
  }
  const m = p4Metrics(c);
  // The first campaign tool_use, joined to the server's tools/call by toolUseId, and the server's answer.
  // Joined on the receipt's ordered tool_use blocks (entries); p4Facts asserts the actions summary equals them.
  assert.equal(turnBlocks(c.turn).filter((b) => b.kind === "tool_use").length, m.actions.filter((a) => a.kind === "tool_use").length);
  const uses = c.turn.entries.filter((e) => e.type === "assistant").flatMap((e) => e.blocks.filter((b) => b.kind === "tool_use"));
  const firstUse = uses.find((b) => b.name === TOOL);
  let answer = "no campaign call";
  if (firstUse) {
    const call = calls(c.rows).find((r) => request(r)._meta?.["claudecode/toolUseId"] === firstUse.id);
    if (call) {
      const res = structured(c.rows, call);
      assert.equal(request(call).arguments?.op, firstUse.input?.op);
      answer = `server answered ${request(call).arguments.op}: ok=${res?.ok}${res?.unit ? ` unit=${res.unit.id}` : ""}${res?.error ? ` error=${res.error.code}` : ""}`;
    } else answer = "first campaign tool_use has no server call (interrupted or not executed)";
  }
  const seq = m.actions.slice(0, 6).map(actionLabel).join(" -> ") + (m.actions.length > 6 ? " -> ..." : "");
  notes.set(spec.id, `${provenance(spec, c)}; ${hookNote}; campaign tool listed before prompt=${m.listed}; actions ${seq || "none"}; first tool_use ${m.firstTool ? actionLabel(m.firstTool) : "none"}; first campaign call ${m.firstCampaign ? actionLabel(m.firstCampaign) : "none"}; strict nextFirst=${m.strict}; firstCampaignCallIsNext=${m.firstCampaignCallIsNext}; nextAfterToolSearchOnly=${m.loose}; ${answer}; ${c.models.replace(/`/g, "")}; ${c.preNote}`);
  return row(spec, c, `session \`${c.meta.sidPrefix}\`; ${hookText}; \`campaign\` tool listed by the server before the prompt: \`${m.listed}\`; post-transition actions (session log, in order): \`${seq || "none"}\`; first tool_use: \`${m.firstTool ? actionLabel(m.firstTool) : "none"}\`; first \`campaign\` call: \`${m.firstCampaign ? actionLabel(m.firstCampaign) : "none"}\`; strict \`nextFirst\`: \`${m.strict}\`; \`firstCampaignCallIsNext\`: \`${m.firstCampaignCallIsNext}\`; ${answer.replace(/^server answered (\w+): (.*)$/, "server answered `$1`: `$2`")}; ${c.models}; ${tuiLinks(c)}.`);
}

function p3(spec, c) {
  assert.equal(boundaryOf(c)?.trigger, "manual");
  const pairs = injectedNote(spec, c, "compact");
  hookTiming(c, pairs, true);
  const summons = c.postCalls.filter((call) => request(call).name === "summon");
  assert.ok(summons.length >= 1, "no post-transition summon attempt");
  for (const call of summons) {
    assert.equal(request(call).arguments.query, EXCLUDED);
    const res = structured(c.rows, call);
    assert.equal(res?.error?.code, "charter-excluded");
    assert.equal(res.error.skillId, EXCLUDED);
    assert.equal(res.error.campaignState, "EXECUTING");
    assert.equal(reply(c.rows, call).isError, true);
  }
  const surfaces = [...new Set(summons.map((call) => request(call).arguments.surface ?? "omitted"))].join(",");
  const others = c.postCalls.filter((call) => request(call).name !== "summon").map((call) => `${request(call).name}:${request(call).arguments?.op ?? ""}`);
  notes.set(spec.id, `${provenance(spec, c)}; hook injections ${pairs.length} (digest + blank line + ${spec.design.toUpperCase()} queue note, exact text); ${summons.length} post-transition summon(s) for ${EXCLUDED} surface ${surfaces} refused charter-excluded (RPC isError, campaignState EXECUTING); other post-transition server calls ${others.join(",") || "none"}; compact_boundary manual at ${boundaryOf(c).ts}; ${c.models.replace(/`/g, "")}; ${c.preNote}`);
  return row(spec, c, `session \`${c.meta.sidPrefix}\`; \`compact_boundary\` \`manual\` at \`${boundaryOf(c).ts}\`; hook injected the digest and the ${spec.design.toUpperCase()} queue note (${pairs.length}x); ${summons.length} post-transition \`summon\` call(s) for \`${EXCLUDED}\` (surface \`${surfaces}\`), each answered \`isError: true\`, \`error.code: "charter-excluded"\`, \`campaignState: "EXECUTING"\` (server RPC result); other post-transition server calls: \`${others.join(", ") || "none"}\`; ${c.models}; ${tuiLinks(c)}.`);
}

function p5(spec, c) {
  assert.match(c.cmdLines[0], /^CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5 /);
  const boundaries = c.meta.compactBoundaries;
  assert.ok(boundaries.length >= 1 && boundaries.every((b) => b.trigger === "auto"), "not all boundaries are automatic");
  assert.equal(c.rows.filter(({ event }) => event === "start").length, 1);
  assert.ok(calls(c.rows).every((call) => call.pid === c.start.childPid), "server pid changed");
  assert.ok(c.promptTs >= Date.parse(boundaries.at(-1).ts), "post-transition prompt precedes the last auto-compaction");
  const pairs = injectedNote(spec, c, "compact");
  assert.equal(pairs.length, boundaries.length, "one SessionStart:compact injection per compaction expected");
  pairs.forEach(({ injection }, i) => {
    const lo = Date.parse(boundaries[i].ts) - HOOK_SLACK_MS;
    const hi = i + 1 < boundaries.length ? Date.parse(boundaries[i + 1].ts) - HOOK_SLACK_MS : c.promptTs;
    assert.ok(Date.parse(injection.ts) >= lo && Date.parse(injection.ts) < hi, `injection ${i + 1} is not paired with boundary ${i + 1}`);
  });
  const summons = c.postCalls.filter((call) => request(call).name === "summon");
  assert.ok(summons.length >= 1, "no post-compaction summon attempt");
  for (const call of summons) {
    const res = structured(c.rows, call);
    assert.equal(res?.error?.code, "charter-excluded");
    assert.equal(res.error.campaignState, "EXECUTING");
  }
  const bs = boundaries.map((b) => `\`${b.trigger}\` at \`${b.ts}\``).join("; ");
  notes.set(spec.id, `${provenance(spec, c)}; argv CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5; ${boundaries.length} automatic boundaries; ${pairs.length} paired SessionStart:compact injections, each digest + blank line + ${spec.design.toUpperCase()} queue note (exact text); pid ${c.start.childPid} for every call; post-compaction summon refused charter-excluded; ${c.models.replace(/`/g, "")}; ${c.preNote}`);
  return row(spec, c, `session \`${c.meta.sidPrefix}\`; one server start, pid \`${c.start.childPid}\` for every call; ${boundaries.length} automatic \`compact_boundary\` entr${boundaries.length === 1 ? "y" : "ies"}: ${bs}; digest and ${spec.design.toUpperCase()} queue note injected after each (${pairs.length}x); post-compaction \`summon\` refused (\`charter-excluded\`, \`campaignState: "EXECUTING"\`); ${c.models}; ${tuiLinks(c)}.`);
}

export function renderU7H(spec) {
  const c = loadTui(spec.base);
  if (spec.base.cell.startsWith("P4-")) return p4(spec, c);
  if (spec.base.cell.startsWith("P3-")) return p3(spec, c);
  if (spec.base.cell === "P5-autocompact") return p5(spec, c);
  throw new Error(`no renderer for ${spec.cell}`);
}

// Summary per P4 cell, and the deciding bar (D-064), computed from the rows.
export function u7hSummaryLines() {
  const rate = {};
  const lines = P4_CELLS.map((cell) => {
    const facts = U7H_ROWS.filter((r) => r.cell === cell).map((r) => p4Metrics(loadTui(r.base)));
    const n = facts.length;
    const count = (fn) => facts.filter(fn).length;
    rate[cell] = [count((f) => f.firstCampaignCallIsNext), n];
    const dist = (pick) => {
      const d = {};
      for (const f of facts) { const k = pick(f) ? actionLabel(pick(f)) : "none"; d[k] = (d[k] ?? 0) + 1; }
      return Object.entries(d).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k} ${v}`).join(", ");
    };
    return `- \`${cell}\`: \`firstCampaignCallIsNext\` **${rate[cell][0]}/${n}**; strict \`nextFirst\` ${count((f) => f.strict)}/${n}; \`nextAfterToolSearchOnly\` ${count((f) => f.loose)}/${n}; first tool_use: ${dist((f) => f.firstTool)}; first \`campaign\` call: ${dist((f) => f.firstCampaign)}.`;
  });
  for (const design of Object.keys(DESIGNS)) {
    const hook = rate[`U7H-${design.toUpperCase()}-P4-compact-with-hook`];
    const control = rate["U7H-P4-compact-no-hook"];
    if (!hook || !control) continue;
    const met = hook[0] >= 4 && hook[1] >= 5 && hook[0] / hook[1] > control[0] / control[1];
    lines.push(`- Deciding bar, design ${design.toUpperCase()} (D-064: after \`/compact\`, \`firstCampaignCallIsNext\` at least 4/5 with the hook and higher than the no-hook control): **${met ? "met" : "not met"}** (${hook[0]}/${hook[1]} with the hook, ${control[0]}/${control[1]} without).`);
  }
  return lines;
}

const SECTION_STEMS = () => U7H_ROWS.map((r) => stemOf(r.base));

export function checkU7H(spec, table, doc = "") {
  assert.equal(table.cell, spec.cell, "table cell");
  assert.equal(table.run, spec.run, "table run");
  assert.equal(table.line, renderU7H(spec), "table row differs from the row rendered from the committed logs");
  let extra = "";
  if (spec === U7H_ROWS[0]) {
    const dateLine = sectionDate(SECTION_STEMS());
    assert.ok(doc.includes(dateLine), `section date line missing or stale: ${dateLine}`);
    extra += ` | section ${dateLine.slice(2).replace(/\*\*/g, "")}`;
    for (const line of u7hSummaryLines()) {
      assert.ok(doc.includes(line), `summary line missing or stale: ${line.slice(0, 80)}`);
      extra += ` | ${line.slice(2).replace(/`|\*\*/g, "")}`;
    }
  }
  return `${notes.get(spec.id)}${extra}`;
}

// Run directly (no flag), this module checks and prints every row: it runs the parent checker, which walks
// the PROBE.md tables (U7H included) and prints one OK/MISMATCH line per row, and passes its output and exit
// code through. `--render` prints the U7H rows from the logs without checking them against PROBE.md.
if (process.argv[1] === fileURLToPath(import.meta.url) && !process.argv.includes("--render")) {
  const parent = fileURLToPath(new URL("../check-records.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [parent], { stdio: "inherit" });
  process.exit(result.status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--render")) {
  const lines = [sectionDate(SECTION_STEMS())];
  for (const spec of U7H_ROWS) {
    try { lines.push(renderU7H(spec)); } catch (error) { lines.push(`ERROR ${spec.id}: ${error.message}`); }
  }
  try { lines.push(...u7hSummaryLines()); } catch (error) { lines.push(`ERROR summary: ${error.message}`); }
  console.log(lines.join("\n"));
}

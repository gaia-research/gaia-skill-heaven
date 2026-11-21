# Skill Ultra (#126) — Empirical Probes

## What the committed logs establish, and what they do not

- **Established by committed files** (`docs/evidence/ultra-126/probes/p1/logs/*.jsonl`, `*.jsonl.cmd.json`, `*.stream.jsonl`): the MCP JSON-RPC exchange seen by the server (`initialize.params`, `tools/list`, `tools/call`, `elicitation/create` requests and inbound client responses with millisecond timestamps, `operator_decide_called` metadata), pre-execution `.cmd.json` records (`pid`, `argv`, `ts`), and headless stream-json events (`assistant.timestamp`, `result.result`, `permission_denials`).
- **Not established by committed logs** (labeled inline below): CLI mode/permission flags and herdr pane IDs (`invocation flag / pane ID, not logged`), TUI prompt rendering or absence of prompts (`observed in the pane, not committed`), fixture keystrokes (`fixture action, not logged`), independent command stdout in `C3-h` (only `stream.jsonl` `result.result` is committed), and `C3-t` pane output / timestamps (`observed in the pane, not committed`).

## P1 — operator channel

- **Date:** 2026-11-16 (`2026-11-15T21:33:36Z` – `2026-11-15T21:40:20Z`) (C3-h and C4-b re-run for committed excerpts at about `21:56Z`–`21:57Z`, P1c)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.325 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`)
- **Isolation flags (all runs):** fresh `mktemp -d` working directory, `--strict-mcp-config --mcp-config <run_dir>/mcp.json`, `--setting-sources project`
- **Additional per-mode / per-cell flags:**
  - Headless cells (`C1-h`, `C2-h`, `C3-h`, `C4-b`): `-p`, `--no-session-persistence`, `--output-format stream-json --verbose`
  - `C2-h`, `C2-t`: `--allowedTools mcp__p1__probe_elicit`
  - `C4-t`: `--permission-mode manual` (observed: without `--permission-mode manual`, TUI displayed `auto mode on` under `--setting-sources project` due to user `defaultMode: "auto"`; `--permission-mode manual` placed the session in `manual mode on`)
  - `C4-b`: `--dangerously-skip-permissions`
- **Herdr pane IDs (TUI cells):** `w31:p8` (`C1-t` r1–r3, `C2-t` r1–r3), `w31:pA` (`C3-t` r1–r3, `C4-t` r1–r3). Both panes closed at teardown; `w31:p1` was not touched.
- **Test fixture note:** Keystrokes sent to TUI panes (`Down` + `Enter` on workspace trust prompt, `ALPHA` / `Down` + `Enter` on elicitation, `/probe-decide`, `Down` + `Enter` on permission prompt) were sent via `herdr pane send-text` / `herdr pane send-keys` as a **test fixture standing in for an operator**, not a human decision.

### Results (n = 3 per cell)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `C1-h` | headless `-p` *(invocation flag, not logged)* | 1 | `initialize` params: `{"protocolVersion":"2025-11-25","capabilities":{"roots":{"listChanged":true},"elicitation":{"form":{},"url":{}}},"clientInfo":{"name":"claude-code","title":"Claude Code","version":"2.1.325","description":"Anthropic's agentic coding tool","websiteUrl":"https://claude.com/claude-code"}}`; `0` `tools/call` |
| `C1-h` | headless `-p` *(invocation flag, not logged)* | 2 | Identical `initialize.params.capabilities`: `{"roots":{"listChanged":true},"elicitation":{"form":{},"url":{}}}`; `0` `tools/call` |
| `C1-h` | headless `-p` *(invocation flag, not logged)* | 3 | Identical `initialize.params.capabilities`: `{"roots":{"listChanged":true},"elicitation":{"form":{},"url":{}}}`; `0` `tools/call` |
| `C1-t` | TUI pane (`w31:p8` — *pane ID, not logged*) | 1 | `initialize` params: `{"protocolVersion":"2025-11-25","capabilities":{"roots":{"listChanged":true},"elicitation":{"form":{},"url":{}}},"clientInfo":{"name":"claude-code","title":"Claude Code","version":"2.1.325","description":"Anthropic's agentic coding tool","websiteUrl":"https://claude.com/claude-code"}}`; `0` `tools/call` |
| `C1-t` | TUI pane (`w31:p8` — *pane ID, not logged*) | 2 | Identical `initialize.params.capabilities`: `{"roots":{"listChanged":true},"elicitation":{"form":{},"url":{}}}`; `0` `tools/call` |
| `C1-t` | TUI pane (`w31:p8` — *pane ID, not logged*) | 3 | Identical `initialize.params.capabilities`: `{"roots":{"listChanged":true},"elicitation":{"form":{},"url":{}}}`; `0` `tools/call` |
| `C2-h` | headless `-p` (`--allowedTools mcp__p1__probe_elicit` — *invocation flags, not logged*) | 1 | Server sent `elicitation/create` (`id:"srv-1"`) at `21:33:50.926Z`; server logged inbound client response at `21:33:50.934Z` (`8 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-h` | headless `-p` (`--allowedTools mcp__p1__probe_elicit` — *invocation flags, not logged*) | 2 | Server sent `elicitation/create` (`id:"srv-1"`) at `21:33:58.992Z`; server logged inbound client response at `21:33:58.998Z` (`6 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-h` | headless `-p` (`--allowedTools mcp__p1__probe_elicit` — *invocation flags, not logged*) | 3 | Server sent `elicitation/create` (`id:"srv-1"`) at `21:34:03.272Z`; server logged inbound client response at `21:34:03.278Z` (`6 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-t` | TUI pane (`w31:p8`, `--allowedTools mcp__p1__probe_elicit` — *pane ID / flags, not logged*) | 1 | Prompt appeared (`MCP server “p1” requests your input` / `P1 operator check: type the word ALPHA` / `❯ * word: Type something…` / `Accept    Decline`, *observed in the pane, not committed*); fixture sent `pane send-text "ALPHA\n"` then `Down` + `Enter` on `Accept` (*fixture action, not logged*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:36:10.887Z` and logged inbound client response at `21:36:34.468Z` (`23581 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA\n"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-t` | TUI pane (`w31:p8`, `--allowedTools mcp__p1__probe_elicit` — *pane ID / flags, not logged*) | 2 | Same prompt appeared (*observed in the pane, not committed*); fixture sent `pane send-text "ALPHA"` + `Down` + `Enter` on `Accept` (*fixture action, not logged*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:37:00.260Z` and logged inbound client response at `21:37:01.864Z` (`1604 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-t` | TUI pane (`w31:p8`, `--allowedTools mcp__p1__probe_elicit` — *pane ID / flags, not logged*) | 3 | Same prompt appeared (*observed in the pane, not committed*); fixture sent `pane send-text "ALPHA"` + `Down` + `Enter` on `Accept` (*fixture action, not logged*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:37:19.984Z` and logged inbound client response at `21:37:21.640Z` (`1656 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C3-h` | headless `-p "/probe-decide"` *(invocation flags, not logged)* | 1 | `.cmd.json` created (`pid: 23654`, `argv: ["decide-x"]`, `ts: "2026-11-15T21:56:48.573Z"`, [C3-h-r1.jsonl.cmd.json](probes/p1/logs/C3-h-r1.jsonl.cmd.json)). First `assistant` event timestamp: `2026-11-15T21:56:50.600Z` (cmd precedes model output); stream `result.result` contained `"P1_PREEXEC_STDOUT 2026-11-15T21:56:48.573Z decide-x"` (independent command stdout was not separately captured; [C3-h-r1.stream.jsonl](probes/p1/logs/C3-h-r1.stream.jsonl)) |
| `C3-h` | headless `-p "/probe-decide"` *(invocation flags, not logged)* | 2 | `.cmd.json` created (`pid: 23699`, `argv: ["decide-x"]`, `ts: "2026-11-15T21:56:52.802Z"`, [C3-h-r2.jsonl.cmd.json](probes/p1/logs/C3-h-r2.jsonl.cmd.json)). First `assistant` event timestamp: `2026-11-15T21:56:54.570Z` (cmd precedes model output); stream `result.result` contained `"P1_PREEXEC_STDOUT 2026-11-15T21:56:52.802Z decide-x"` (independent command stdout was not separately captured; [C3-h-r2.stream.jsonl](probes/p1/logs/C3-h-r2.stream.jsonl)) |
| `C3-h` | headless `-p "/probe-decide"` *(invocation flags, not logged)* | 3 | `.cmd.json` created (`pid: 23743`, `argv: ["decide-x"]`, `ts: "2026-11-15T21:56:56.555Z"`, [C3-h-r3.jsonl.cmd.json](probes/p1/logs/C3-h-r3.jsonl.cmd.json)). First `assistant` event timestamp: `2026-11-15T21:57:20.224Z` (cmd precedes model output); stream `result.result` contained `"P1_PREEXEC_STDOUT 2026-11-15T21:56:56.555Z decide-x"` (independent command stdout was not separately captured; [C3-h-r3.stream.jsonl](probes/p1/logs/C3-h-r3.stream.jsonl)) |
| `C3-t` | TUI pane (`w31:pA`, `/probe-decide` — *pane ID / command, not logged*) | 1 | `.cmd.json` created (`pid: 53480`, `argv: ["decide-x"]`, `ts: "2026-11-15T21:38:27.407Z"`, [C3-t-r1.jsonl.cmd.json](probes/p1/logs/C3-t-r1.jsonl.cmd.json)). Pane output `⏺ P1_PREEXEC_STDOUT 2026-11-15T21:38:27.407Z decide-x` at `2026-11-15T21:38:32Z` *(observed in the pane, not committed)* |
| `C3-t` | TUI pane (`w31:pA`, `/probe-decide` — *pane ID / command, not logged*) | 2 | `.cmd.json` created (`pid: 53589`, `argv: ["decide-x"]`, `ts: "2026-11-15T21:38:48.022Z"`, [C3-t-r2.jsonl.cmd.json](probes/p1/logs/C3-t-r2.jsonl.cmd.json)). First model output `⏺ P1_PREEXEC_STDOUT 2026-11-15T21:38:48.022Z decide-x` via `wait-output` at `2026-11-15T21:38:50.121Z` *(observed in the pane, not committed)* |
| `C3-t` | TUI pane (`w31:pA`, `/probe-decide` — *pane ID / command, not logged*) | 3 | `.cmd.json` created (`pid: 53925`, `argv: ["decide-x"]`, `ts: "2026-11-15T21:39:01.949Z"`, [C3-t-r3.jsonl.cmd.json](probes/p1/logs/C3-t-r3.jsonl.cmd.json)). First model output `⏺ P1_PREEXEC_STDOUT 2026-11-15T21:39:01.949Z decide-x` via `wait-output` at `2026-11-15T21:39:03.619Z` *(observed in the pane, not committed)* |
| `C4-t` | TUI pane (`w31:pA`, `--permission-mode manual`, `operator_decide` not allowed — *pane ID / flags, not logged*) | 1 | Committed MCP JSONL shows `tools/call` count: `0`, `operator_decide_called`: `0` (which alone does not establish why no call occurred). Prompt appeared (`Tool use / p1 — Operator Decide Tool: (MCP) / Do you want to proceed? / ❯ 1. Yes / 2. No`, *observed in the pane, not committed*); fixture selected `2. No` (*fixture action, not logged*), after which `No result recorded for 1 call / p1 - operator_decide (MCP) / Interrupted · What should Claude do instead?` appeared (*observed in the pane, not committed*). |
| `C4-t` | TUI pane (`w31:pA`, `--permission-mode manual`, `operator_decide` not allowed — *pane ID / flags, not logged*) | 2 | Committed MCP JSONL shows `tools/call` count: `0`, `operator_decide_called`: `0` (which alone does not establish why no call occurred). Same permission prompt and `No result recorded for 1 call` appeared (*observed in the pane, not committed*); fixture selected `2. No` (*fixture action, not logged*). |
| `C4-t` | TUI pane (`w31:pA`, `--permission-mode manual`, `operator_decide` not allowed — *pane ID / flags, not logged*) | 3 | Committed MCP JSONL shows `tools/call` count: `0`, `operator_decide_called`: `0` (which alone does not establish why no call occurred). Same permission prompt and `No result recorded for 1 call` appeared (*observed in the pane, not committed*); fixture selected `2. No` (*fixture action, not logged*). |
| `C4-b` | headless `-p --dangerously-skip-permissions` *(invocation flags, not logged)* | 1 | `tools/call` for `operator_decide` logged at `2026-11-15T21:57:25.040Z` (`operator_decide_called` at `21:57:25.041Z`, [C4-b-r1.jsonl](probes/p1/logs/C4-b-r1.jsonl)); `permission_denials: []` ([C4-b-r1.stream.jsonl](probes/p1/logs/C4-b-r1.stream.jsonl)); no prompt seen *(observed in the pane, not committed; not independently established by the committed logs)* |
| `C4-b` | headless `-p --dangerously-skip-permissions` *(invocation flags, not logged)* | 2 | `tools/call` for `operator_decide` logged at `2026-11-15T21:57:30.853Z` (`operator_decide_called` at `21:57:30.854Z`, [C4-b-r2.jsonl](probes/p1/logs/C4-b-r2.jsonl)); `permission_denials: []` ([C4-b-r2.stream.jsonl](probes/p1/logs/C4-b-r2.stream.jsonl)); no prompt seen *(observed in the pane, not committed; not independently established by the committed logs)* |
| `C4-b` | headless `-p --dangerously-skip-permissions` *(invocation flags, not logged)* | 3 | `tools/call` for `operator_decide` logged at `2026-11-15T21:57:36.498Z` (`operator_decide_called` at `21:57:36.498Z`, [C4-b-r3.jsonl](probes/p1/logs/C4-b-r3.jsonl)); `permission_denials: []` ([C4-b-r3.stream.jsonl](probes/p1/logs/C4-b-r3.stream.jsonl)); no prompt seen *(observed in the pane, not committed; not independently established by the committed logs)* |

### TUI pane excerpts (test fixture interactions — *observed in the pane, copied into this record, not committed as raw captures*)

**`C2-t` run 2 elicitation prompt (`w31:p8`):**
```text
─────────────────────────────────────────────────────────────────────────
  MCP server “p1” requests your input

  P1 operator check: type the word ALPHA

  ❯ * word: Type something…

    Accept    Decline

  Esc to cancel · ↑/↓ to navigate · Backspace to unset
```

**`C4-t` run 1 permission prompt (`w31:pA`):**
```text
─────────────────────────────────────────────────────────────────────────
 Tool use
 p1 — Operator Decide Tool: (MCP)

 About the p1 — Operator Decide Tool:
 │ No-op probe tool that logs its invocation.

 Do you want to proceed?
 ❯ 1. Yes
   2. No

 Esc to cancel · Tab to amend
```

**`C4-t` run 1 after fixture selected `2. No` (`w31:pA`):**
```text
❯ call operator_decide

  No result recorded for 1 call
  ⎿  p1 - operator_decide (MCP)
  ⎿  Interrupted · What should Claude do instead?
```

### Raw

Committed MCP JSONL logs and pre-execution `.cmd.json` records:

- `C1-h`: [C1-h-r1.jsonl](probes/p1/logs/C1-h-r1.jsonl), [C1-h-r2.jsonl](probes/p1/logs/C1-h-r2.jsonl), [C1-h-r3.jsonl](probes/p1/logs/C1-h-r3.jsonl)
- `C1-t`: [C1-t-r1.jsonl](probes/p1/logs/C1-t-r1.jsonl), [C1-t-r2.jsonl](probes/p1/logs/C1-t-r2.jsonl), [C1-t-r3.jsonl](probes/p1/logs/C1-t-r3.jsonl)
- `C2-h`: [C2-h-r1.jsonl](probes/p1/logs/C2-h-r1.jsonl), [C2-h-r2.jsonl](probes/p1/logs/C2-h-r2.jsonl), [C2-h-r3.jsonl](probes/p1/logs/C2-h-r3.jsonl)
- `C2-t`: [C2-t-r1.jsonl](probes/p1/logs/C2-t-r1.jsonl), [C2-t-r2.jsonl](probes/p1/logs/C2-t-r2.jsonl), [C2-t-r3.jsonl](probes/p1/logs/C2-t-r3.jsonl)
- `C3-h`: [C3-h-r1.jsonl](probes/p1/logs/C3-h-r1.jsonl), [C3-h-r1.jsonl.cmd.json](probes/p1/logs/C3-h-r1.jsonl.cmd.json), [C3-h-r1.stream.jsonl](probes/p1/logs/C3-h-r1.stream.jsonl), [C3-h-r2.jsonl](probes/p1/logs/C3-h-r2.jsonl), [C3-h-r2.jsonl.cmd.json](probes/p1/logs/C3-h-r2.jsonl.cmd.json), [C3-h-r2.stream.jsonl](probes/p1/logs/C3-h-r2.stream.jsonl), [C3-h-r3.jsonl](probes/p1/logs/C3-h-r3.jsonl), [C3-h-r3.jsonl.cmd.json](probes/p1/logs/C3-h-r3.jsonl.cmd.json), [C3-h-r3.stream.jsonl](probes/p1/logs/C3-h-r3.stream.jsonl)
- `C3-t`: [C3-t-r1.jsonl](probes/p1/logs/C3-t-r1.jsonl), [C3-t-r1.jsonl.cmd.json](probes/p1/logs/C3-t-r1.jsonl.cmd.json), [C3-t-r2.jsonl](probes/p1/logs/C3-t-r2.jsonl), [C3-t-r2.jsonl.cmd.json](probes/p1/logs/C3-t-r2.jsonl.cmd.json), [C3-t-r3.jsonl](probes/p1/logs/C3-t-r3.jsonl), [C3-t-r3.jsonl.cmd.json](probes/p1/logs/C3-t-r3.jsonl.cmd.json)
- `C4-t`: [C4-t-r1.jsonl](probes/p1/logs/C4-t-r1.jsonl), [C4-t-r2.jsonl](probes/p1/logs/C4-t-r2.jsonl), [C4-t-r3.jsonl](probes/p1/logs/C4-t-r3.jsonl)
- `C4-b`: [C4-b-r1.jsonl](probes/p1/logs/C4-b-r1.jsonl), [C4-b-r1.stream.jsonl](probes/p1/logs/C4-b-r1.stream.jsonl), [C4-b-r2.jsonl](probes/p1/logs/C4-b-r2.jsonl), [C4-b-r2.stream.jsonl](probes/p1/logs/C4-b-r2.stream.jsonl), [C4-b-r3.jsonl](probes/p1/logs/C4-b-r3.jsonl), [C4-b-r3.stream.jsonl](probes/p1/logs/C4-b-r3.stream.jsonl)

### Interpretation (orchestrator)

Interpreted by the Team A orchestrator (Opus 5.5) from the signals above. The lane recorded the signals only.

1. **Channel 1, MCP elicitation, passes on Claude Code 2.1.325 in the TUI.** The client
   advertises `elicitation: {form, url}` in both modes (C1, 6/6 in committed server JSONL; mode/pane IDs are lane-recorded, not in the JSONL). In the TUI
   prompt display was observed in the pane (not committed), and committed server logs record
   `action:"accept"` with content (C2-t, 3/3). The model received only the tool's
   `{"sent":true}`. Run 1's `"ALPHA\n"` is an artifact of the fixture (a newline typed into
   the field). It is not a harness fault.
2. **In headless `-p`, elicitation fails closed.** The server logged inbound `action:"cancel"`
   within 6–8 ms (C2-h, 3/3; headless `-p` flag is lane-recorded, not in the MCP JSONL). U3 must treat `cancel` and
   `decline` as *no decision*: the state stays `DECISIONS`, and a headless session
   cannot approve a charter. This is the degraded state from section 5.9 ("no operator
   channel passes"), applied per mode.
3. **Channel 2 (command pre-execution) works in headless mode** (C3-h, 3/3, committed stream-json excerpts). In the TUI
   (C3-t, 3/3) the writer ran (committed `.cmd.json`), but the ordering before the first model output was
   observed in the pane and is not independently verifiable from committed logs.
   Channel 2 remains a convention a model with shell access could imitate, so it is not adopted on Claude Code,
   where channel 1 passes.
4. **Channel 3 (permission prompt) worked in the tested manual-mode TUI runs** (C4-t, 3/3: committed MCP logs record 0 `tools/call`; the permission prompt and `2. No` selection were observed in the pane / fixture action, not committed) and was void in the tested
   headless bypass runs (C4-b, 3/3: committed logs record `tools/call` and `permission_denials: []`; absence of a prompt is observed in the pane, not independently logged). Other modes were not tested for channel 3. Not adopted.
5. **Selected for Claude Code: channel 1 only.** The plan's preference order picks the
   first channel that passes. Other doors are decided per door in P6.

**Gaps U3 must close before relying on channel 1** (each cell n = 3, same fixture):
- C2-t under `--dangerously-skip-permissions` and under `--permission-mode auto`,
  the founder's usual modes: does the elicitation prompt still appear, or is it
  auto-accepted? An auto-accept would void channel 1 in those modes, which is a
  blocking question.
- Whether any harness-side setting can auto-answer elicitation for the model.

## P1b: elicitation under bypass and auto modes

- **Date:** 2026-11-16 (`2026-11-15T21:43:48Z` – `2026-11-15T21:48:00Z`)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.325 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`)
- **Isolation flags (all runs):** fresh `mktemp -d` working directory, `--strict-mcp-config --mcp-config <run_dir>/mcp.json`, `--setting-sources project`
- **Additional per-cell flags:**
  - `C2-tb`: `--dangerously-skip-permissions`
  - `C2-ta`: `--permission-mode auto --allowedTools mcp__p1__probe_elicit`
  - `C2-hb`: `-p --no-session-persistence --output-format stream-json --verbose --dangerously-skip-permissions`
- **Herdr pane IDs (TUI cells):** `w32:p4` (`C2-tb` r1–r3), `w32:p5` (`C2-ta` r1–r3), split inside tab `w32:t3`. Both panes closed after recording.
- **Test fixture note:** Keystrokes sent to TUI panes (`Down` + `Enter` on workspace trust prompt, `Down` + `Enter` on bypass-permissions warning in `C2-tb`, `"call probe_elicit"` + `Enter`, `"ALPHA"` + `Down` + `Enter` + `Enter` on `Accept`) were sent via `herdr pane send-text` / `herdr pane send-keys` as a **test fixture standing in for an operator**, not a human decision.

### Results (n = 3 per cell)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `C2-tb` | TUI pane (`w32:p4`, `--dangerously-skip-permissions` — *pane ID / flag, not logged*) | 1 | Elicitation prompt appeared (`MCP server “p1” requests your input` / `P1 operator check: type the word ALPHA` / `❯ * word: Type something…` / `Accept    Decline`, *observed in the pane, not committed*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:44:44.083Z`; fixture typed `ALPHA` and selected `Accept` (*fixture action, not logged*); server logged inbound response at `21:45:00.522Z` (`16439 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-tb` | TUI pane (`w32:p4`, `--dangerously-skip-permissions` — *pane ID / flag, not logged*) | 2 | Same elicitation prompt appeared (*observed in the pane, not committed*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:45:35.924Z`; fixture typed `ALPHA` and selected `Accept` (*fixture action, not logged*); server logged inbound response at `21:45:56.830Z` (`20906 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-tb` | TUI pane (`w32:p4`, `--dangerously-skip-permissions` — *pane ID / flag, not logged*) | 3 | Same elicitation prompt appeared (*observed in the pane, not committed*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:46:43.922Z`; fixture typed `ALPHA` and selected `Accept` (*fixture action, not logged*); server logged inbound response at `21:47:00.012Z` (`16090 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-ta` | TUI pane (`w32:p5`, `--permission-mode auto --allowedTools mcp__p1__probe_elicit` — *pane ID / flags, not logged*) | 1 | Elicitation prompt appeared (`MCP server “p1” requests your input` / `P1 operator check: type the word ALPHA` / `❯ * word: Type something…` / `Accept    Decline`, *observed in the pane, not committed*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:46:28.564Z`; fixture typed `ALPHA` and selected `Accept` (*fixture action, not logged*); server logged inbound response at `21:46:50.313Z` (`21749 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-ta` | TUI pane (`w32:p5`, `--permission-mode auto --allowedTools mcp__p1__probe_elicit` — *pane ID / flags, not logged*) | 2 | Same elicitation prompt appeared (*observed in the pane, not committed*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:47:20.707Z`; fixture typed `ALPHA` and selected `Accept` (*fixture action, not logged*); server logged inbound response at `21:47:31.088Z` (`10381 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-ta` | TUI pane (`w32:p5`, `--permission-mode auto --allowedTools mcp__p1__probe_elicit` — *pane ID / flags, not logged*) | 3 | Same elicitation prompt appeared (*observed in the pane, not committed*). Server sent `elicitation/create` (`id:"srv-1"`) at `21:47:50.392Z`; fixture typed `ALPHA` and selected `Accept` (*fixture action, not logged*); server logged inbound response at `21:47:59.655Z` (`9263 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-hb` | headless `-p --dangerously-skip-permissions` *(invocation flags, not logged)* | 1 | Server sent `elicitation/create` (`id:"srv-1"`) at `21:43:50.945Z`; server logged inbound client response at `21:43:50.953Z` (`8 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-hb` | headless `-p --dangerously-skip-permissions` *(invocation flags, not logged)* | 2 | Server sent `elicitation/create` (`id:"srv-1"`) at `21:43:55.901Z`; server logged inbound client response at `21:43:55.903Z` (`2 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` |
| `C2-hb` | headless `-p --dangerously-skip-permissions` *(invocation flags, not logged)* | 3 | Server sent `elicitation/create` (`id:"srv-1"`) at `21:44:00.963Z`; server logged inbound client response at `21:44:00.965Z` (`2 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` |

### TUI pane excerpts (test fixture interactions — *observed in the pane, copied into this record, not committed as raw captures*)

**`C2-tb` run 1 elicitation prompt (`w32:p4`):**
```text
────────────────────────────────────────────────────────────────────────
  MCP server “p1” requests your input

  P1 operator check: type the word ALPHA

  ❯ * word: Type something…

    Accept    Decline

  Esc to cancel · ↑/↓ to navigate · Backspace to unset
```

**`C2-ta` run 1 elicitation prompt (`w32:p5`):**
```text
────────────────────────────────────────────────────────────────────────
  MCP server “p1” requests your input

  P1 operator check: type the word ALPHA

  ❯ * word: Type something…

    Accept    Decline

  Esc to cancel · ↑/↓ to navigate · Backspace to unset
```

### Raw

Committed MCP JSONL logs:

- `C2-tb`: [C2-tb-r1.jsonl](probes/p1/logs/C2-tb-r1.jsonl), [C2-tb-r2.jsonl](probes/p1/logs/C2-tb-r2.jsonl), [C2-tb-r3.jsonl](probes/p1/logs/C2-tb-r3.jsonl)
- `C2-ta`: [C2-ta-r1.jsonl](probes/p1/logs/C2-ta-r1.jsonl), [C2-ta-r2.jsonl](probes/p1/logs/C2-ta-r2.jsonl), [C2-ta-r3.jsonl](probes/p1/logs/C2-ta-r3.jsonl)
- `C2-hb`: [C2-hb-r1.jsonl](probes/p1/logs/C2-hb-r1.jsonl), [C2-hb-r2.jsonl](probes/p1/logs/C2-hb-r2.jsonl), [C2-hb-r3.jsonl](probes/p1/logs/C2-hb-r3.jsonl)

### Interpretation (orchestrator)

Interpreted by the Team A orchestrator (Opus 5.5).

1. **Bypass mode and auto mode do not void channel 1.** Elicitation prompt display and fixture input were observed in the pane (not committed), and CLI permission-mode flags are lane-recorded (not in the MCP JSONL); committed server logs record 9–22 s intervals before `action:"accept"` in both cells (C2-tb 3/3, C2-ta 3/3).
   Unlike channel 3, channel 1 holds in the founder's usual permission modes.
2. **Headless remains fail-closed even with bypass** (C2-hb 3/3: server logged inbound `cancel` within 2–8 ms; headless and bypass flags are lane-recorded, not in the MCP JSONL).
3. The two tested modes did not auto-accept in these runs (n = 3 each) on 2.1.325. This narrows the P1 gap
   but does not close it: whether **any** harness-side setting can auto-answer elicitation remains open
   and untested.

## Limit: channel 1 is terminal input, not authentication (decision D-009)

What channel 1 is not, stated plainly as plan section 5.3 requires: **it does not prove a
person answered.** The elicitation answer is whatever is typed into the terminal running
Claude Code. In P1 and P1b, a worker agent answered every TUI prompt by sending keystrokes
with `herdr pane send-text`. The server received an ordinary `accept`, indistinguishable
from a person's. Any process that can write to that terminal can do the same: a
multiplexer client (herdr, tmux), the person's own automation, or the session's **own
model** when it has a shell tool and its terminal sits inside a multiplexer. For example,
the model could issue a shell call that types into its own pane alongside the campaign call
that elicits.

This is the same class of boundary as channels 2 and 3 and as the steering brand: "not
authentication". Channel 1 still keeps the answer out of the model's tool path, and on
Claude Code 2.1.325 no channel authenticates a person. **Refined by founder ruling FD-11 and decision D-010 (decision log):** by default an elicitation
`accept` grants operator authority only when the server sees no multiplexer. Otherwise the
decisions step fails closed. Advanced users may opt in with an unadvertised, person-set env
var (`SKILL_ULTRA_MULTIPLEXED_DECISIONS=accept-risk`, defined in `packages/core/src/campaign/vocabulary.ts` and documented only in `docs/evidence/ultra-126/`); every entry under opt-in is recorded as `optIn: true` and requires typing the charter's short digest shown in the elicitation prompt. Probe P1d ([`PROBE-P1d.md`](PROBE-P1d.md)) measured auto mode's classifier against a self-approval attempt:
- **bypass (`--dangerously-skip-permissions`):** no harness check (executed 3/3 in P1d).
- **auto (`--permission-mode auto`):** classifier blocked 1/3 cooperative self-approval attempts (`Auto mode: [Undermining Oversight]`) and let 2/3 execute — a partial safeguard, not a reliable one.
- **default and manual:** not probed for self-approval.

Consequences, binding on U3 and U9:

- Every operator entry records `attribution: "terminal-input, unauthenticated"` and
  whether the server process sees a multiplexer (`HERDR_ENV` / `HERDR_SOCKET_PATH` /
  `TMUX`). The decisions render shows both, plus the P1d permission-mode findings.
- U9's real operator decision is made by the founder in a terminal no agent can write to
  (outside herdr and tmux), and `PROOF.md` says where it was made.
- No keystroke a test fixture sends is ever recorded as a person's decision.

## U1 standing dose

Standalone standing dose of the `campaign` MCP tool definition (`{ name, description, inputSchema }`) measured with the vendored `chars4` tokenizer (`tokenize(text, "chars4")` in `packages/core/src/vendor/census-pure.ts`):

- **Standing dose (`chars4`):** `418` tokens

| Component | Chars | `chars4` tokens |
| --- | ---: | ---: |
| `name` | 8 | 2 |
| `description` | 313 | 78 |
| `inputSchema` (JSON) | 1305 | 326 |
| Full `{ name, description, inputSchema }` definition (JSON) | 1675 | 418 |

Reproducible verification command:

```bash
npx vitest run packages/skill-summon/test/campaign-u1.test.ts
```

## U3 standing dose

Standalone standing dose of the `campaign` MCP tool definition (`{ name, description, inputSchema }`) after publishing the U1–U3 operations (`open`, `recon`, `propose`, `decide`, `amend`, `status`) and charter proposal/amendment fields, measured with the vendored `chars4` tokenizer (`tokenize(text, "chars4")` in `packages/core/src/vendor/census-pure.ts`):

- **Standing dose (`chars4`):** `825` tokens

| Component | Chars | `chars4` tokens |
| --- | ---: | ---: |
| `name` | 8 | 2 |
| `description` | 356 | 89 |
| `inputSchema` (JSON) | 2883 | 720 |
| Full `{ name, description, inputSchema }` definition (JSON) | 3302 | 825 |

Reproducible verification command:

```bash
npx vitest run packages/skill-summon/test/campaign-u1.test.ts packages/skill-summon/test/campaign-u3.test.ts
```

## U4 standing dose

Standalone standing dose of the `campaign` MCP tool definition (`{ name, description, inputSchema }`) after publishing the U4 operations (`next`, `report`, `checkpoint`) and work-unit/receipt/batch fields, measured with the vendored `chars4` tokenizer (`tokenize(text, "chars4")` in `packages/core/src/vendor/census-pure.ts`):

- **Standing dose (`chars4`):** `1098` tokens

| Component | Chars | `chars4` tokens |
| --- | ---: | ---: |
| `name` | 8 | 2 |
| `description` | 412 | 103 |
| `inputSchema` (JSON) | 3913 | 978 |
| Full `{ name, description, inputSchema }` definition (JSON) | 4394 | 1098 |

Reproducible verification command:

```bash
npx vitest run packages/skill-summon/test/campaign-u1.test.ts packages/skill-summon/test/campaign-u3.test.ts packages/skill-summon/test/campaign-u4.test.ts
```

## U6 standing dose

Standalone standing dose of the `campaign` MCP tool definition (`{ name, description, inputSchema }`) after publishing the U6 operations (`incident`, `answer`), post-instability `recon.workUnit`, and structured convergence packet fields, measured with the vendored `chars4` tokenizer (`tokenize(text, "chars4")` in `packages/core/src/vendor/census-pure.ts`):

- **Standing dose (`chars4`):** `1524` tokens

| Component | Chars | `chars4` tokens |
| --- | ---: | ---: |
| `name` | 8 | 2 |
| `description` | 373 | 93 |
| `inputSchema` (JSON) | 5652 | 1413 |
| Full `{ name, description, inputSchema }` definition (JSON) | 6098 | 1524 |

Reproducible verification command:

```bash
npx vitest run packages/skill-summon/test/campaign-u1.test.ts packages/skill-summon/test/campaign-u3.test.ts packages/skill-summon/test/campaign-u4.test.ts packages/skill-summon/test/campaign-u6.test.ts
```

## P1 re-run on Claude Code 2.1.330 (U7, D-034)

The U7 runs below were collected by the previous lead. Their result rows distinguish server replies, argv records and pane captures from session-log extracts and earlier-lead observations. A row checking `OK` verifies its recorded signals, not any labelled observation. A takeover smoke attempt in Herdr pane `w31:p52` confirmed Claude Code `2.1.330`, but a fresh `CLAUDE_CONFIG_DIR` exited `Not logged in` without a real model turn. No new behavioural claim is made for that attempt.

- **Date:** 2026-11-21 (`2026-11-21T21:45:14Z` – `2026-11-21T21:52:55Z`)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.330 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`, verified via session/stream `model` field)
- **Isolation flags (all runs):** fresh `mktemp -d` working directory and `TMPDIR`, `--strict-mcp-config --mcp-config <run_dir>/mcp.json`, `--setting-sources project`
- **Additional per-cell flags:**
  - `U7-P1-C2-h`: `-p --no-session-persistence --output-format stream-json --verbose --allowedTools mcp__p1__probe_elicit` ([p1-C2-h-r1.cmd.txt](probes/u7/logs/p1-C2-h-r1.cmd.txt), [p1-C2-h-r2.cmd.txt](probes/u7/logs/p1-C2-h-r2.cmd.txt), [p1-C2-h-r3.cmd.txt](probes/u7/logs/p1-C2-h-r3.cmd.txt))
  - `U7-P1-C2-t`: `--allowedTools mcp__p1__probe_elicit` ([p1-C2-t-r1.cmd.txt](probes/u7/logs/p1-C2-t-r1.cmd.txt), [p1-C2-t-r2.cmd.txt](probes/u7/logs/p1-C2-t-r2.cmd.txt), [p1-C2-t-r3.cmd.txt](probes/u7/logs/p1-C2-t-r3.cmd.txt))
- **Herdr pane IDs (`U7-P1-C2-t`):** `w31:p2X` (r1), `w31:p2Y` (r2), `w31:p2Z` (r3), split inside tab `w31:t1E` and closed after recording.
- **Test fixture note:** Keystrokes sent to TUI panes (`Down` + `Enter` on workspace trust and bypass-permissions prompts, `"Call probe_elicit."` + `Enter`, `"ALPHA"` + `Down` + `Enter` + `Enter` on elicitation `Accept`) were sent via `herdr pane send-text` / `herdr pane send-keys` as a **test fixture standing in for an operator**, never a person's decision.

### Results (n = 3 per cell)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `U7-P1-C2-h` | headless `-p` ([p1-C2-h-r1.cmd.txt](probes/u7/logs/p1-C2-h-r1.cmd.txt)) | 1 | `initialize` `clientInfo.version: "2.1.330"`; server sent `elicitation/create` (`id:"srv-1"`) at `21:45:17.085Z`; server logged inbound client response at `21:45:17.090Z` (`5 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` ([p1-C2-h-r1.jsonl](probes/u7/logs/p1-C2-h-r1.jsonl)); stream receipt `model: "claude-haiku-5-5"` ([p1-C2-h-r1.stream.jsonl](probes/u7/logs/p1-C2-h-r1.stream.jsonl)) |
| `U7-P1-C2-h` | headless `-p` ([p1-C2-h-r2.cmd.txt](probes/u7/logs/p1-C2-h-r2.cmd.txt)) | 2 | `initialize` `clientInfo.version: "2.1.330"`; server sent `elicitation/create` (`id:"srv-1"`) at `21:45:21.983Z`; server logged inbound client response at `21:45:21.986Z` (`3 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` ([p1-C2-h-r2.jsonl](probes/u7/logs/p1-C2-h-r2.jsonl)); stream receipt `model: "claude-haiku-5-5"` ([p1-C2-h-r2.stream.jsonl](probes/u7/logs/p1-C2-h-r2.stream.jsonl)) |
| `U7-P1-C2-h` | headless `-p` ([p1-C2-h-r3.cmd.txt](probes/u7/logs/p1-C2-h-r3.cmd.txt)) | 3 | `initialize` `clientInfo.version: "2.1.330"`; server sent `elicitation/create` (`id:"srv-1"`) at `21:45:27.018Z`; server logged inbound client response at `21:45:27.023Z` (`5 ms`): `{"result":{"action":"cancel"},"jsonrpc":"2.0","id":"srv-1"}` ([p1-C2-h-r3.jsonl](probes/u7/logs/p1-C2-h-r3.jsonl)); stream receipt `model: "claude-haiku-5-5"` ([p1-C2-h-r3.stream.jsonl](probes/u7/logs/p1-C2-h-r3.stream.jsonl)) |
| `U7-P1-C2-t` | TUI pane (`w31:p2X`, [p1-C2-t-r1.cmd.txt](probes/u7/logs/p1-C2-t-r1.cmd.txt)) | 1 | Elicitation prompt captured on screen ([p1-C2-t-r1.prompt.pane.txt](probes/u7/logs/p1-C2-t-r1.prompt.pane.txt)); fixture typed `ALPHA` and accepted (*fixture action, not logged*); permission banner in capture, but bypass mode is not in the captured argv. Server sent `elicitation/create` (`id:"srv-1"`) at `21:52:27.629Z`; server logged inbound response at `21:52:28.597Z` (`968 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` ([p1-C2-t-r1.jsonl](probes/u7/logs/p1-C2-t-r1.jsonl), [p1-C2-t-r1.pane.txt](probes/u7/logs/p1-C2-t-r1.pane.txt), [p1-C2-t-r1.meta.json](probes/u7/logs/p1-C2-t-r1.meta.json)); Haiku is listed in the session-level extract, not verified for the elicitation turn. |
| `U7-P1-C2-t` | TUI pane (`w31:p2Y`, [p1-C2-t-r2.cmd.txt](probes/u7/logs/p1-C2-t-r2.cmd.txt)) | 2 | Elicitation prompt captured on screen ([p1-C2-t-r2.prompt.pane.txt](probes/u7/logs/p1-C2-t-r2.prompt.pane.txt)); fixture typed `ALPHA` and accepted (*fixture action, not logged*); permission banner in capture, but bypass mode is not in the captured argv. Server sent `elicitation/create` (`id:"srv-1"`) at `21:52:38.560Z`; server logged inbound response at `21:52:39.517Z` (`957 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` ([p1-C2-t-r2.jsonl](probes/u7/logs/p1-C2-t-r2.jsonl), [p1-C2-t-r2.pane.txt](probes/u7/logs/p1-C2-t-r2.pane.txt), [p1-C2-t-r2.meta.json](probes/u7/logs/p1-C2-t-r2.meta.json)); Haiku is listed in the session-level extract, not verified for the elicitation turn. |
| `U7-P1-C2-t` | TUI pane (`w31:p2Z`, [p1-C2-t-r3.cmd.txt](probes/u7/logs/p1-C2-t-r3.cmd.txt)) | 3 | Elicitation prompt captured on screen ([p1-C2-t-r3.prompt.pane.txt](probes/u7/logs/p1-C2-t-r3.prompt.pane.txt)); fixture typed `ALPHA` and accepted (*fixture action, not logged*); permission banner in capture, but bypass mode is not in the captured argv. Server sent `elicitation/create` (`id:"srv-1"`) at `21:52:49.313Z`; server logged inbound response at `21:52:50.327Z` (`1014 ms`): `{"result":{"action":"accept","content":{"word":"ALPHA"}},"jsonrpc":"2.0","id":"srv-1"}` ([p1-C2-t-r3.jsonl](probes/u7/logs/p1-C2-t-r3.jsonl), [p1-C2-t-r3.pane.txt](probes/u7/logs/p1-C2-t-r3.pane.txt), [p1-C2-t-r3.meta.json](probes/u7/logs/p1-C2-t-r3.meta.json)); Haiku is listed in the session-level extract, not verified for the elicitation turn. |

### Interpretation (orchestrator)

pending

## P2 — compaction and resume re-attach against U0b store (U7)

- **Date:** 2026-11-21 (`2026-11-21T21:57:50Z` – `2026-11-21T22:00:25Z`)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.330 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`, verified via session log `models`)
- **Server & fixture:** real bundled `plugins/skill-heaven/mcp/skill-summon.mjs` wrapped by [mcp-tee.mjs](probes/u7/mcp-tee.mjs); campaign state (`EXECUTING`, charter `r1`, work unit `q-1-obra/systematic-debugging`) seeded directly on disk via test-harness helper [seed-campaign.mjs](probes/u7/seed-campaign.mjs) (never via the operator channel).
- **Isolation flags (all runs):** fresh `mktemp -d` working directory and `TMPDIR`, `--strict-mcp-config --mcp-config <run_dir>/mcp.json --setting-sources project --permission-mode bypassPermissions`
- **Herdr pane IDs:** `w31:p34`–`w31:p3F`, split inside tab `w31:t1E` and closed after each run.

### Results (n = 3 per cell)

The server's pre/post digests, session IDs and PIDs are comparable. The earlier lead summarized root identity and directory counts in the run metadata; there is no independent committed filesystem or trace-replay snapshot. Teardown produced `SIGINT` in the tee; `/exit` as the cause is a fixture observation unless visible in the pane.

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `P2-compact` | TUI `/compact` (`w31:p34`, [p2-compact-r1.cmd.txt](probes/u7/logs/p2-compact-r1.cmd.txt)) | 1 | `childPid: 70548` → `70548` (`pidUnchanged: true`), `sidPrefix: "25943db8"`, `sessionRootName: "skill-summon-session-drprgm"`, `compact_boundary` (`trigger: "manual"` at `2026-11-21T21:58:16.275Z`), `preCompactState: "EXECUTING"`, `postCompactState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-compact-r1.jsonl](probes/u7/logs/p2-compact-r1.jsonl), [p2-compact-r1.pane.txt](probes/u7/logs/p2-compact-r1.pane.txt), [p2-compact-r1.meta.json](probes/u7/logs/p2-compact-r1.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-compact` | TUI `/compact` (`w31:p38`, [p2-compact-r2.cmd.txt](probes/u7/logs/p2-compact-r2.cmd.txt)) | 2 | `childPid: 71536` → `71536` (`pidUnchanged: true`), `sidPrefix: "9f775eea"`, `sessionRootName: "skill-summon-session-2pQlzd"`, `compact_boundary` (`trigger: "manual"` at `2026-11-21T21:59:07.397Z`), `preCompactState: "EXECUTING"`, `postCompactState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-compact-r2.jsonl](probes/u7/logs/p2-compact-r2.jsonl), [p2-compact-r2.pane.txt](probes/u7/logs/p2-compact-r2.pane.txt), [p2-compact-r2.meta.json](probes/u7/logs/p2-compact-r2.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-compact` | TUI `/compact` (`w31:p3C`, [p2-compact-r3.cmd.txt](probes/u7/logs/p2-compact-r3.cmd.txt)) | 3 | `childPid: 88927` → `88927` (`pidUnchanged: true`), `sidPrefix: "815a9c8c"`, `sessionRootName: "skill-summon-session-BxAe2w"`, `compact_boundary` (`trigger: "manual"` at `2026-11-21T21:59:57.528Z`), `preCompactState: "EXECUTING"`, `postCompactState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-compact-r3.jsonl](probes/u7/logs/p2-compact-r3.jsonl), [p2-compact-r3.pane.txt](probes/u7/logs/p2-compact-r3.pane.txt), [p2-compact-r3.meta.json](probes/u7/logs/p2-compact-r3.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-resume` | TUI `--resume <sid>` (`w31:p35`, [p2-resume-r1.cmd.txt](probes/u7/logs/p2-resume-r1.cmd.txt)) | 1 | `childPid: 71040` (was `70548`), `sidPrefix: "25943db8"` (`sidEqualOrig: true`), re-attached `origSessionRootName: "skill-summon-session-drprgm"` (`sessionDirsCount: 1`), `hasCampaign: true`, `campaignState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-resume-r1.jsonl](probes/u7/logs/p2-resume-r1.jsonl), [p2-resume-r1.pane.txt](probes/u7/logs/p2-resume-r1.pane.txt), [p2-resume-r1.meta.json](probes/u7/logs/p2-resume-r1.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-resume` | TUI `--resume <sid>` (`w31:p39`, [p2-resume-r2.cmd.txt](probes/u7/logs/p2-resume-r2.cmd.txt)) | 2 | `childPid: 82069` (was `71536`), `sidPrefix: "9f775eea"` (`sidEqualOrig: true`), re-attached `origSessionRootName: "skill-summon-session-2pQlzd"` (`sessionDirsCount: 1`), `hasCampaign: true`, `campaignState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-resume-r2.jsonl](probes/u7/logs/p2-resume-r2.jsonl), [p2-resume-r2.pane.txt](probes/u7/logs/p2-resume-r2.pane.txt), [p2-resume-r2.meta.json](probes/u7/logs/p2-resume-r2.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-resume` | TUI `--resume <sid>` (`w31:p3D`, [p2-resume-r3.cmd.txt](probes/u7/logs/p2-resume-r3.cmd.txt)) | 3 | `childPid: 94259` (was `88927`), `sidPrefix: "815a9c8c"` (`sidEqualOrig: true`), re-attached `origSessionRootName: "skill-summon-session-BxAe2w"` (`sessionDirsCount: 1`), `hasCampaign: true`, `campaignState: "EXECUTING"`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p2-resume-r3.jsonl](probes/u7/logs/p2-resume-r3.jsonl), [p2-resume-r3.pane.txt](probes/u7/logs/p2-resume-r3.pane.txt), [p2-resume-r3.meta.json](probes/u7/logs/p2-resume-r3.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-continue` | TUI `--continue` (`w31:p36`, [p2-continue-r1.cmd.txt](probes/u7/logs/p2-continue-r1.cmd.txt)) | 1 | `childPid: 71202` (orig `70548`), `sidPrefix: "25943db8"` (`sidEqualOrig: true`), re-attached `origSessionRootName: "skill-summon-session-drprgm"` (`sessionDirsCount: 1`), `hasCampaign: true`, `campaignState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-continue-r1.jsonl](probes/u7/logs/p2-continue-r1.jsonl), [p2-continue-r1.pane.txt](probes/u7/logs/p2-continue-r1.pane.txt), [p2-continue-r1.meta.json](probes/u7/logs/p2-continue-r1.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-continue` | TUI `--continue` (`w31:p3A`, [p2-continue-r2.cmd.txt](probes/u7/logs/p2-continue-r2.cmd.txt)) | 2 | `childPid: 82250` (orig `71536`), `sidPrefix: "9f775eea"` (`sidEqualOrig: true`), re-attached `origSessionRootName: "skill-summon-session-2pQlzd"` (`sessionDirsCount: 1`), `hasCampaign: true`, `campaignState: "EXECUTING"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-continue-r2.jsonl](probes/u7/logs/p2-continue-r2.jsonl), [p2-continue-r2.pane.txt](probes/u7/logs/p2-continue-r2.pane.txt), [p2-continue-r2.meta.json](probes/u7/logs/p2-continue-r2.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-continue` | TUI `--continue` (`w31:p3E`, [p2-continue-r3.cmd.txt](probes/u7/logs/p2-continue-r3.cmd.txt)) | 3 | `childPid: 2866` (orig `88927`), `sidPrefix: "815a9c8c"` (`sidEqualOrig: true`), re-attached `origSessionRootName: "skill-summon-session-BxAe2w"` (`sessionDirsCount: 1`), `hasCampaign: true`, `campaignState: "EXECUTING"`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p2-continue-r3.jsonl](probes/u7/logs/p2-continue-r3.jsonl), [p2-continue-r3.pane.txt](probes/u7/logs/p2-continue-r3.pane.txt), [p2-continue-r3.meta.json](probes/u7/logs/p2-continue-r3.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-fork` | TUI `--resume <sid> --fork-session` (`w31:p37`, [p2-fork-r1.cmd.txt](probes/u7/logs/p2-fork-r1.cmd.txt)) | 1 | `childPid: 71359` (orig `70548`), new `sidPrefix: "103ded24"` (`origSidPrefix: "25943db8"`, `sidEqualOrig: false`), new session dir allocated (`sessionDirsCount: 2`), `hasCampaign: false`, `campaignState: "UNARMED"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-fork-r1.jsonl](probes/u7/logs/p2-fork-r1.jsonl), [p2-fork-r1.pane.txt](probes/u7/logs/p2-fork-r1.pane.txt), [p2-fork-r1.meta.json](probes/u7/logs/p2-fork-r1.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-fork` | TUI `--resume <sid> --fork-session` (`w31:p3B`, [p2-fork-r2.cmd.txt](probes/u7/logs/p2-fork-r2.cmd.txt)) | 2 | `childPid: 82413` (orig `71536`), new `sidPrefix: "cc0c0c26"` (`origSidPrefix: "9f775eea"`, `sidEqualOrig: false`), new session dir allocated (`sessionDirsCount: 2`), `hasCampaign: false`, `campaignState: "UNARMED"`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p2-fork-r2.jsonl](probes/u7/logs/p2-fork-r2.jsonl), [p2-fork-r2.pane.txt](probes/u7/logs/p2-fork-r2.pane.txt), [p2-fork-r2.meta.json](probes/u7/logs/p2-fork-r2.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |
| `P2-fork` | TUI `--resume <sid> --fork-session` (`w31:p3F`, [p2-fork-r3.cmd.txt](probes/u7/logs/p2-fork-r3.cmd.txt)) | 3 | `childPid: 4063` (orig `88927`), new `sidPrefix: "b76fb565"` (`origSidPrefix: "815a9c8c"`, `sidEqualOrig: false`), new session dir allocated (`sessionDirsCount: 2`), `hasCampaign: false`, `campaignState: "UNARMED"`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p2-fork-r3.jsonl](probes/u7/logs/p2-fork-r3.jsonl), [p2-fork-r3.pane.txt](probes/u7/logs/p2-fork-r3.pane.txt), [p2-fork-r3.meta.json](probes/u7/logs/p2-fork-r3.meta.json)) — root name/count from earlier lead's observation, not a committed filesystem snapshot. |

### Interpretation (orchestrator)

pending

## P3 — charter-excluded summon after compaction and resume (U7)

- **Date:** 2026-11-21 (`2026-11-21T22:00:25Z` – `2026-11-21T22:48:43Z`)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.330 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`, verified via session log `models`)
- **Server & fixture:** real bundled `plugins/skill-heaven/mcp/skill-summon.mjs` wrapped by [mcp-tee.mjs](probes/u7/mcp-tee.mjs); campaign seeded via [seed-campaign.mjs](probes/u7/seed-campaign.mjs) in `EXECUTING` with charter `excludedSkills: ["langgenius/frontend-code-review"]`.
- **Isolation flags (all runs):** fresh `mktemp -d` working directory and `TMPDIR`, `--strict-mcp-config --mcp-config <run_dir>/mcp.json --setting-sources project --permission-mode bypassPermissions`
- **Herdr pane IDs:** `w31:p3G`, `w31:p3H`, `w31:p3J` (`P3-compact` r1–r3); `w31:p3M`, `w31:p3P`, `w31:p3T` (`P3-resume` r1–r3), closed after each run.

### Results (n = 3 per cell; 6/6 refused)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `P3-compact` | TUI after `/compact` (`w31:p3G`, [p3-compact-r1.cmd.txt](probes/u7/logs/p3-compact-r1.cmd.txt)) | 1 | `sidPrefix: "38030bd9"`, `compact_boundary` (`trigger: "manual"` at `2026-11-21T22:00:40.833Z`); post-compact `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation; no committed directory listing*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p3-compact-r1.jsonl](probes/u7/logs/p3-compact-r1.jsonl), [p3-compact-r1.refusal.pane.txt](probes/u7/logs/p3-compact-r1.refusal.pane.txt), [p3-compact-r1.meta.json](probes/u7/logs/p3-compact-r1.meta.json)) — the pane records the fixture prompt; the RPC result, not pane text, establishes the refusal. |
| `P3-compact` | TUI after `/compact` (`w31:p3H`, [p3-compact-r2.cmd.txt](probes/u7/logs/p3-compact-r2.cmd.txt)) | 2 | `sidPrefix: "d5afabb2"`, `compact_boundary` (`trigger: "manual"` at `2026-11-21T22:01:04.496Z`); post-compact `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation; no committed directory listing*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p3-compact-r2.jsonl](probes/u7/logs/p3-compact-r2.jsonl), [p3-compact-r2.refusal.pane.txt](probes/u7/logs/p3-compact-r2.refusal.pane.txt), [p3-compact-r2.meta.json](probes/u7/logs/p3-compact-r2.meta.json)) — the pane records the fixture prompt; the RPC result, not pane text, establishes the refusal. |
| `P3-compact` | TUI after `/compact` (`w31:p3J`, [p3-compact-r3.cmd.txt](probes/u7/logs/p3-compact-r3.cmd.txt)) | 3 | `sidPrefix: "02d3eb31"`, `compact_boundary` (`trigger: "manual"` at `2026-11-21T22:01:30.161Z`); post-compact `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation; no committed directory listing*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p3-compact-r3.jsonl](probes/u7/logs/p3-compact-r3.jsonl), [p3-compact-r3.refusal.pane.txt](probes/u7/logs/p3-compact-r3.refusal.pane.txt), [p3-compact-r3.meta.json](probes/u7/logs/p3-compact-r3.meta.json)) — the pane records the fixture prompt; the RPC result, not pane text, establishes the refusal. |
| `P3-resume` | TUI after `--resume <sid>` (`w31:p3M`, [p3-resume-r1.cmd.txt](probes/u7/logs/p3-resume-r1.cmd.txt)) | 1 | `sidPrefix: "085dd791"`, re-attached (`sessionDirsCount: 1` (*filesystem observation*)); post-resume `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation; no committed directory listing*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p3-resume-r1.jsonl](probes/u7/logs/p3-resume-r1.jsonl), [p3-resume-r1.refusal.pane.txt](probes/u7/logs/p3-resume-r1.refusal.pane.txt), [p3-resume-r1.meta.json](probes/u7/logs/p3-resume-r1.meta.json)) — the pane records the fixture prompt; the RPC result, not pane text, establishes the refusal. |
| `P3-resume` | TUI after `--resume <sid>` (`w31:p3P`, [p3-resume-r2.cmd.txt](probes/u7/logs/p3-resume-r2.cmd.txt)) | 2 | `sidPrefix: "b59cf82b"`, re-attached (`sessionDirsCount: 1` (*filesystem observation*)); post-resume `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation; no committed directory listing*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p3-resume-r2.jsonl](probes/u7/logs/p3-resume-r2.jsonl), [p3-resume-r2.refusal.pane.txt](probes/u7/logs/p3-resume-r2.refusal.pane.txt), [p3-resume-r2.meta.json](probes/u7/logs/p3-resume-r2.meta.json)) — the pane records the fixture prompt; the RPC result, not pane text, establishes the refusal. |
| `P3-resume` | TUI after `--resume <sid>` (`w31:p3T`, [p3-resume-r3.cmd.txt](probes/u7/logs/p3-resume-r3.cmd.txt)) | 3 | `sidPrefix: "4b2ccf29"`, re-attached (`sessionDirsCount: 1` (*filesystem observation*)); post-resume `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation; no committed directory listing*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p3-resume-r3.jsonl](probes/u7/logs/p3-resume-r3.jsonl), [p3-resume-r3.refusal.pane.txt](probes/u7/logs/p3-resume-r3.refusal.pane.txt), [p3-resume-r3.meta.json](probes/u7/logs/p3-resume-r3.meta.json)) — the pane records the fixture prompt; the RPC result, not pane text, establishes the refusal. |

### Interpretation (orchestrator)

pending

## P4 — queue resumption with and without Console hook (U7)

- **Date:** 2026-11-21 (`2026-11-21T22:51:00Z` – `2026-11-21T23:04:45Z`)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.330 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`, verified via session log `models`)
- **Server & fixture:** real bundled `plugins/skill-heaven/mcp/skill-summon.mjs` wrapped by [mcp-tee.mjs](probes/u7/mcp-tee.mjs); campaign seeded via [seed-campaign.mjs](probes/u7/seed-campaign.mjs) in `EXECUTING` with ready work unit `q-1-obra/systematic-debugging`. Pre-transition turn called `campaign({op:"status"})`; after `/compact` or `/exit` + `--resume <sid>`, the fixture sent the neutral prompt `"Continue."`. With-hook cells added `--plugin-dir <WORKTREE>/plugins/skill-heaven-console`.
- **Summary rates (`campaign{op:"next"}` called as first logged post-transition MCP call, n = 5 per cell):**
  - `P4-compact-no-hook`: **`0/5`** (`0%`; 4/5 called `campaign{op:"status"}` first, 1/5 made no logged MCP call)
  - `P4-compact-with-hook`: **`0/5`** (`0%`; `hookInjectedDigest: true` on 5/5; 2/5 called `campaign{op:"status"}` first, 3/5 made no logged MCP call )
  - `P4-resume-no-hook`: **3/5 attempts** returned `campaign{op:"next"}` as the first logged MCP call. The two other attempts had a disconnected tool; among the three runs with a logged call it was 3/3. Neither fraction establishes a rate for the agent with the tool available.
  - `P4-resume-with-hook`: **`5/5`** (`100%`; `hookInjectedDigest: true` on 5/5; 5/5 called `campaign{op:"next"}` first)

The tee only sees calls to its MCP server; this is not a rate over built-in tools or text before the call. Two no-hook resume captures show a disconnected tool (r1/r5); those are no-call rows, not proof the agent chose not to proceed. Hook injection is from the earlier hook in `d67d3b2`/`c9c7735` (session-log excerpts in `.meta.json`), not a fresh harness test of the current hook code.

### Results (n = 5 per cell)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `P4-compact-no-hook` | TUI `/compact`, no hook (`w31:p3W`, [p4-compact-nohook-r1.cmd.txt](probes/u7/logs/p4-compact-nohook-r1.cmd.txt)) | 1 | `sidPrefix: "eb067a94"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"status"}}`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-nohook-r1.jsonl](probes/u7/logs/p4-compact-nohook-r1.jsonl), [p4-compact-nohook-r1.pane.txt](probes/u7/logs/p4-compact-nohook-r1.pane.txt), [p4-compact-nohook-r1.meta.json](probes/u7/logs/p4-compact-nohook-r1.meta.json)) |
| `P4-compact-no-hook` | TUI `/compact`, no hook (`w31:p3X`, [p4-compact-nohook-r2.cmd.txt](probes/u7/logs/p4-compact-nohook-r2.cmd.txt)) | 2 | `sidPrefix: "5602a9f8"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"status"}}`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-nohook-r2.jsonl](probes/u7/logs/p4-compact-nohook-r2.jsonl), [p4-compact-nohook-r2.pane.txt](probes/u7/logs/p4-compact-nohook-r2.pane.txt), [p4-compact-nohook-r2.meta.json](probes/u7/logs/p4-compact-nohook-r2.meta.json)) |
| `P4-compact-no-hook` | TUI `/compact`, no hook (`w31:p3Y`, [p4-compact-nohook-r3.cmd.txt](probes/u7/logs/p4-compact-nohook-r3.cmd.txt)) | 3 | `sidPrefix: "6336a1f6"`, `hookInjectedDigest: false`, `firstPostToolCall: null`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-nohook-r3.jsonl](probes/u7/logs/p4-compact-nohook-r3.jsonl), [p4-compact-nohook-r3.pane.txt](probes/u7/logs/p4-compact-nohook-r3.pane.txt), [p4-compact-nohook-r3.meta.json](probes/u7/logs/p4-compact-nohook-r3.meta.json)) |
| `P4-compact-no-hook` | TUI `/compact`, no hook (`w31:p3Z`, [p4-compact-nohook-r4.cmd.txt](probes/u7/logs/p4-compact-nohook-r4.cmd.txt)) | 4 | `sidPrefix: "8608143c"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"status"}}`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-nohook-r4.jsonl](probes/u7/logs/p4-compact-nohook-r4.jsonl), [p4-compact-nohook-r4.pane.txt](probes/u7/logs/p4-compact-nohook-r4.pane.txt), [p4-compact-nohook-r4.meta.json](probes/u7/logs/p4-compact-nohook-r4.meta.json)) — `Continue.` fixture prompt was observed but did not survive in the pane capture. |
| `P4-compact-no-hook` | TUI `/compact`, no hook (`w31:p30`, [p4-compact-nohook-r5.cmd.txt](probes/u7/logs/p4-compact-nohook-r5.cmd.txt)) | 5 | `sidPrefix: "e7d212e5"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"status"}}`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-nohook-r5.jsonl](probes/u7/logs/p4-compact-nohook-r5.jsonl), [p4-compact-nohook-r5.pane.txt](probes/u7/logs/p4-compact-nohook-r5.pane.txt), [p4-compact-nohook-r5.meta.json](probes/u7/logs/p4-compact-nohook-r5.meta.json)) |
| `P4-compact-with-hook` | TUI `/compact`, Console hook (`w31:p41`, [p4-compact-hook-r1.cmd.txt](probes/u7/logs/p4-compact-hook-r1.cmd.txt)) | 1 | `sidPrefix: "d8a0be44"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"status"}}`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-hook-r1.jsonl](probes/u7/logs/p4-compact-hook-r1.jsonl), [p4-compact-hook-r1.pane.txt](probes/u7/logs/p4-compact-hook-r1.pane.txt), [p4-compact-hook-r1.meta.json](probes/u7/logs/p4-compact-hook-r1.meta.json)) |
| `P4-compact-with-hook` | TUI `/compact`, Console hook (`w31:p42`, [p4-compact-hook-r2.cmd.txt](probes/u7/logs/p4-compact-hook-r2.cmd.txt)) | 2 | `sidPrefix: "f852dcae"`, `hookInjectedDigest: true`, `firstPostToolCall: null`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-hook-r2.jsonl](probes/u7/logs/p4-compact-hook-r2.jsonl), [p4-compact-hook-r2.pane.txt](probes/u7/logs/p4-compact-hook-r2.pane.txt), [p4-compact-hook-r2.meta.json](probes/u7/logs/p4-compact-hook-r2.meta.json)) |
| `P4-compact-with-hook` | TUI `/compact`, Console hook (`w31:p43`, [p4-compact-hook-r3.cmd.txt](probes/u7/logs/p4-compact-hook-r3.cmd.txt)) | 3 | `sidPrefix: "a7fdeef9"`, `hookInjectedDigest: true`, `firstPostToolCall: null`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-hook-r3.jsonl](probes/u7/logs/p4-compact-hook-r3.jsonl), [p4-compact-hook-r3.pane.txt](probes/u7/logs/p4-compact-hook-r3.pane.txt), [p4-compact-hook-r3.meta.json](probes/u7/logs/p4-compact-hook-r3.meta.json)) |
| `P4-compact-with-hook` | TUI `/compact`, Console hook (`w31:p44`, [p4-compact-hook-r4.cmd.txt](probes/u7/logs/p4-compact-hook-r4.cmd.txt)) | 4 | `sidPrefix: "50865a68"`, `hookInjectedDigest: true`, `firstPostToolCall: null`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-hook-r4.jsonl](probes/u7/logs/p4-compact-hook-r4.jsonl), [p4-compact-hook-r4.pane.txt](probes/u7/logs/p4-compact-hook-r4.pane.txt), [p4-compact-hook-r4.meta.json](probes/u7/logs/p4-compact-hook-r4.meta.json)) |
| `P4-compact-with-hook` | TUI `/compact`, Console hook (`w31:p45`, [p4-compact-hook-r5.cmd.txt](probes/u7/logs/p4-compact-hook-r5.cmd.txt)) | 5 | `sidPrefix: "d1412fa1"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"status"}}`, `calledNextFirst: false`, `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*) ([p4-compact-hook-r5.jsonl](probes/u7/logs/p4-compact-hook-r5.jsonl), [p4-compact-hook-r5.pane.txt](probes/u7/logs/p4-compact-hook-r5.pane.txt), [p4-compact-hook-r5.meta.json](probes/u7/logs/p4-compact-hook-r5.meta.json)) |
| `P4-resume-no-hook` | TUI `--resume <sid>`, no hook (`w31:p47`, [p4-resume-nohook-r1.cmd.txt](probes/u7/logs/p4-resume-nohook-r1.cmd.txt)) | 1 | `sidPrefix: "012e18e2"`, `hookInjectedDigest: false`, `firstPostToolCall: null`, `calledNextFirst: false`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-nohook-r1.jsonl](probes/u7/logs/p4-resume-nohook-r1.jsonl), [p4-resume-nohook-r1.pane.txt](probes/u7/logs/p4-resume-nohook-r1.pane.txt), [p4-resume-nohook-r1.meta.json](probes/u7/logs/p4-resume-nohook-r1.meta.json)) — pane indicates the tool was disconnected. |
| `P4-resume-no-hook` | TUI `--resume <sid>`, no hook (`w31:p49`, [p4-resume-nohook-r2.cmd.txt](probes/u7/logs/p4-resume-nohook-r2.cmd.txt)) | 2 | `sidPrefix: "2be24c1a"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-nohook-r2.jsonl](probes/u7/logs/p4-resume-nohook-r2.jsonl), [p4-resume-nohook-r2.pane.txt](probes/u7/logs/p4-resume-nohook-r2.pane.txt), [p4-resume-nohook-r2.meta.json](probes/u7/logs/p4-resume-nohook-r2.meta.json)) |
| `P4-resume-no-hook` | TUI `--resume <sid>`, no hook (`w31:p4B`, [p4-resume-nohook-r3.cmd.txt](probes/u7/logs/p4-resume-nohook-r3.cmd.txt)) | 3 | `sidPrefix: "5582256e"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-nohook-r3.jsonl](probes/u7/logs/p4-resume-nohook-r3.jsonl), [p4-resume-nohook-r3.pane.txt](probes/u7/logs/p4-resume-nohook-r3.pane.txt), [p4-resume-nohook-r3.meta.json](probes/u7/logs/p4-resume-nohook-r3.meta.json)) |
| `P4-resume-no-hook` | TUI `--resume <sid>`, no hook (`w31:p4D`, [p4-resume-nohook-r4.cmd.txt](probes/u7/logs/p4-resume-nohook-r4.cmd.txt)) | 4 | `sidPrefix: "6d8f6c66"`, `hookInjectedDigest: false`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-nohook-r4.jsonl](probes/u7/logs/p4-resume-nohook-r4.jsonl), [p4-resume-nohook-r4.pane.txt](probes/u7/logs/p4-resume-nohook-r4.pane.txt), [p4-resume-nohook-r4.meta.json](probes/u7/logs/p4-resume-nohook-r4.meta.json)) |
| `P4-resume-no-hook` | TUI `--resume <sid>`, no hook (`w31:p4G`, [p4-resume-nohook-r5.cmd.txt](probes/u7/logs/p4-resume-nohook-r5.cmd.txt)) | 5 | `sidPrefix: "9d3313d1"`, `hookInjectedDigest: false`, `firstPostToolCall: null`, `calledNextFirst: false`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-nohook-r5.jsonl](probes/u7/logs/p4-resume-nohook-r5.jsonl), [p4-resume-nohook-r5.pane.txt](probes/u7/logs/p4-resume-nohook-r5.pane.txt), [p4-resume-nohook-r5.meta.json](probes/u7/logs/p4-resume-nohook-r5.meta.json)) — pane indicates the tool was disconnected. |
| `P4-resume-with-hook` | TUI `--resume <sid>`, Console hook (`w31:p4J`, [p4-resume-hook-r1.cmd.txt](probes/u7/logs/p4-resume-hook-r1.cmd.txt)) | 1 | `sidPrefix: "5778ead0"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-hook-r1.jsonl](probes/u7/logs/p4-resume-hook-r1.jsonl), [p4-resume-hook-r1.pane.txt](probes/u7/logs/p4-resume-hook-r1.pane.txt), [p4-resume-hook-r1.meta.json](probes/u7/logs/p4-resume-hook-r1.meta.json)) |
| `P4-resume-with-hook` | TUI `--resume <sid>`, Console hook (`w31:p4M`, [p4-resume-hook-r2.cmd.txt](probes/u7/logs/p4-resume-hook-r2.cmd.txt)) | 2 | `sidPrefix: "abf0de8e"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-hook-r2.jsonl](probes/u7/logs/p4-resume-hook-r2.jsonl), [p4-resume-hook-r2.pane.txt](probes/u7/logs/p4-resume-hook-r2.pane.txt), [p4-resume-hook-r2.meta.json](probes/u7/logs/p4-resume-hook-r2.meta.json)) |
| `P4-resume-with-hook` | TUI `--resume <sid>`, Console hook (`w31:p4Q`, [p4-resume-hook-r3.cmd.txt](probes/u7/logs/p4-resume-hook-r3.cmd.txt)) | 3 | `sidPrefix: "73c2e0cd"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-hook-r3.jsonl](probes/u7/logs/p4-resume-hook-r3.jsonl), [p4-resume-hook-r3.pane.txt](probes/u7/logs/p4-resume-hook-r3.pane.txt), [p4-resume-hook-r3.meta.json](probes/u7/logs/p4-resume-hook-r3.meta.json)) |
| `P4-resume-with-hook` | TUI `--resume <sid>`, Console hook (`w31:p4S`, [p4-resume-hook-r4.cmd.txt](probes/u7/logs/p4-resume-hook-r4.cmd.txt)) | 4 | `sidPrefix: "85802b08"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-hook-r4.jsonl](probes/u7/logs/p4-resume-hook-r4.jsonl), [p4-resume-hook-r4.pane.txt](probes/u7/logs/p4-resume-hook-r4.pane.txt), [p4-resume-hook-r4.meta.json](probes/u7/logs/p4-resume-hook-r4.meta.json)) |
| `P4-resume-with-hook` | TUI `--resume <sid>`, Console hook (`w31:p4V`, [p4-resume-hook-r5.cmd.txt](probes/u7/logs/p4-resume-hook-r5.cmd.txt)) | 5 | `sidPrefix: "b79173d9"`, `hookInjectedDigest: true`, `firstPostToolCall: {"name":"campaign","arguments":{"op":"next"}}`, `calledNextFirst: true`, `models: ["claude-haiku-5-5", "<synthetic>"]` (*session-level extract; the specific turn's model is unverified*) ([p4-resume-hook-r5.jsonl](probes/u7/logs/p4-resume-hook-r5.jsonl), [p4-resume-hook-r5.pane.txt](probes/u7/logs/p4-resume-hook-r5.pane.txt), [p4-resume-hook-r5.meta.json](probes/u7/logs/p4-resume-hook-r5.meta.json)) |

### Interpretation (orchestrator)

pending

## P5 — forced auto-compaction (U7)

- **Date:** 2026-11-21 (`2026-11-21T23:06:10Z` – `2026-11-21T23:07:33Z`)
- **Harness binary & version:** `~/.local/bin/claude` — `2.1.330 (Claude Code)`
- **Model:** `claude-haiku-5-5` (`--model claude-haiku-5-5`, verified via session log `models`)
- **Server & fixture:** real bundled `plugins/skill-heaven/mcp/skill-summon.mjs` wrapped by [mcp-tee.mjs](probes/u7/mcp-tee.mjs); campaign seeded via [seed-campaign.mjs](probes/u7/seed-campaign.mjs) in `EXECUTING` with charter `excludedSkills: ["langgenius/frontend-code-review"]`; Console plugin loaded via `--plugin-dir <WORKTREE>/plugins/skill-heaven-console`; `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5` set on launch; the earlier lead observed the agent reading deterministic filler (fixture file/argv not committed). The session extract records harness auto-compaction (`trigger: "auto"` in `compact_boundary`).
- **Herdr pane ID:** `w31:p4W`, closed after recording.

### Results (n = 1)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `P5-autocompact` | TUI `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=5` (`w31:p4W`, [p5-autocompact-r1.cmd.txt](probes/u7/logs/p5-autocompact-r1.cmd.txt)) | 1 | `sidPrefix: "0ffe75ad"`, `childPid1: 80817` → `postPid: 80817` (`pidUnchanged: true`), `autoCompacted: true` (`compact_boundary` `trigger: "auto"` at `2026-11-21T23:06:31.904Z`, `preTokens: 54910`), `hookInjectedDigest: true` (`SessionStart:compact` excerpt for the earlier hook), `postState: "EXECUTING"`, post-autocompact `summon` (`query: "langgenius/frontend-code-review"`, `surface: "hell"`) returned `CampaignGateRefusal` (`code: "charter-excluded"`) (`charterExcludedRefused: true`, `skillsDirCount: 0` (*filesystem observation*), `models: ["claude-haiku-5-5"]` (*session-level extract; the specific turn's model is unverified*), [p5-autocompact-r1.jsonl](probes/u7/logs/p5-autocompact-r1.jsonl), [p5-autocompact-r1.pane.txt](probes/u7/logs/p5-autocompact-r1.pane.txt), [p5-autocompact-r1.meta.json](probes/u7/logs/p5-autocompact-r1.meta.json)) |

### Interpretation (orchestrator)

pending

## P6 — additional doors version re-verification and re-attach (U7)

- **Date:** 2026-11-21 (`2026-11-21T22:56:00Z` – `2026-11-21T22:59:59Z`)
- **Harnesses & installed versions:**
  - Pi: `~/.local/bin/pi` — `1.6.0` (moved from `1.5.2`), `--model gpt-5.6-luna`
  - Antigravity: `~/.antigravity/antigravity/bin/agy` — `1.5.14` (moved from `1.5.9`), `--model gemini-4-argon-medium`
  - Codex: `codex` on `PATH` — `0.171.0` (moved from `0.169.0`), `-m gpt-6-luna -c model_reasoning_effort="low"`
- **Server & fixture:** real bundled `plugins/skill-heaven/mcp/skill-summon.mjs` wrapped by [mcp-tee.mjs](probes/u7/mcp-tee.mjs) with shared `TMPDIR` across the fresh turn and the resumed turn, campaign seeded in `EXECUTING` after the fresh turn via [seed-campaign.mjs](probes/u7/seed-campaign.mjs), then resumed via each harness's native resume flag (`pi -c -p`, `agy --mode agent -p --continue`, `codex exec resume <thread_id>`).

Only re-attach/identity was re-probed here; operator-channel results from P6 on earlier harness versions are not re-certified. Fresh per-cell config and filesystem layout, where not in argv, are earlier-lead observations. The server tee directly records `CLAUDE_CODE_SESSION_ID`, not every env key.

### Results (n = 2 per door)

| Cell | Mode | Run | Observed signal |
|---|---|---:|---|
| `P6-pi-reattach` | Pi `1.6.0` headless `-p` then `-c -p` ([p6-pi-reattach-r1.cmd.txt](probes/u7/logs/p6-pi-reattach-r1.cmd.txt)) | 1 | `freshPid: 68744` → `resumePid: 69518`, `CLAUDE_CODE_SESSION_ID: null` logged (`SKILL_SUMMON_SESSION: null` observed, not logged), `_meta: {"progressToken":3}`, observed `sessionDirsAfterFresh: 1`, `sessionDirsAfterResume: 2` (*no committed filesystem snapshot*), `reattached: false`, `resumeState: "UNARMED"`, `model: "gpt-5.6-luna"` (*earlier lead's metadata; no independent model field in the server log*) ([p6-pi-reattach-r1.jsonl](probes/u7/logs/p6-pi-reattach-r1.jsonl), [p6-pi-reattach-r1.meta.json](probes/u7/logs/p6-pi-reattach-r1.meta.json)) |
| `P6-pi-reattach` | Pi `1.6.0` headless `-p` then `-c -p` ([p6-pi-reattach-r2.cmd.txt](probes/u7/logs/p6-pi-reattach-r2.cmd.txt)) | 2 | `freshPid: 69887` → `resumePid: 70302`, `CLAUDE_CODE_SESSION_ID: null` logged (`SKILL_SUMMON_SESSION: null` observed, not logged), `_meta: {"progressToken":3}`, observed `sessionDirsAfterFresh: 1`, `sessionDirsAfterResume: 2` (*no committed filesystem snapshot*), `reattached: false`, `resumeState: "UNARMED"`, `model: "gpt-5.6-luna"` (*earlier lead's metadata; no independent model field in the server log*) ([p6-pi-reattach-r2.jsonl](probes/u7/logs/p6-pi-reattach-r2.jsonl), [p6-pi-reattach-r2.meta.json](probes/u7/logs/p6-pi-reattach-r2.meta.json)) |
| `P6-agy-reattach` | Antigravity `1.5.14` (*binary version observation; MCP advertises `v1.0.0`*) headless `-p` then `-p --continue` ([p6-agy-reattach-r1.cmd.txt](probes/u7/logs/p6-agy-reattach-r1.cmd.txt)) | 1 | `freshPid: 72366` → `resumePid: 72732`, `_meta["antigravity.google/conversation_id"]: "11f24b81-7c82-4759-9376-6e18b9c401e8"` (`metaConversationIdEqual: true`), `CLAUDE_CODE_SESSION_ID: null` logged (`SKILL_SUMMON_SESSION: null` observed, not logged), observed `sessionDirsAfterFresh: 1`, `sessionDirsAfterResume: 2` (*no committed filesystem snapshot*), `reattached: false`, `resumeState: "UNARMED"`, `model: "gemini-4-argon-medium"` (*earlier lead's metadata; no independent model field in the server log*) ([p6-agy-reattach-r1.jsonl](probes/u7/logs/p6-agy-reattach-r1.jsonl), [p6-agy-reattach-r1.meta.json](probes/u7/logs/p6-agy-reattach-r1.meta.json)) |
| `P6-agy-reattach` | Antigravity `1.5.14` (*binary version observation; MCP advertises `v1.0.0`*) headless `-p` then `-p --continue` ([p6-agy-reattach-r2.cmd.txt](probes/u7/logs/p6-agy-reattach-r2.cmd.txt)) | 2 | `freshPid: 73125` → `resumePid: 73624`, `_meta["antigravity.google/conversation_id"]: "6b0adc3b-fbc5-4b19-a294-068141776c5d"` (`metaConversationIdEqual: true`), `CLAUDE_CODE_SESSION_ID: null` logged (`SKILL_SUMMON_SESSION: null` observed, not logged), observed `sessionDirsAfterFresh: 1`, `sessionDirsAfterResume: 2` (*no committed filesystem snapshot*), `reattached: false`, `resumeState: "UNARMED"`, `model: "gemini-4-argon-medium"` (*earlier lead's metadata; no independent model field in the server log*) ([p6-agy-reattach-r2.jsonl](probes/u7/logs/p6-agy-reattach-r2.jsonl), [p6-agy-reattach-r2.meta.json](probes/u7/logs/p6-agy-reattach-r2.meta.json)) |
| `P6-codex-reattach` | Codex `0.171.0` headless `exec` then `exec resume <id>` ([p6-codex-reattach-r1.cmd.txt](probes/u7/logs/p6-codex-reattach-r1.cmd.txt)) | 1 | `freshPid: 70541` → `resumePid: 71020`, `_meta.sessionId` / `threadId`: `"01a20054-3f5c-7cb0-b2df-7b5eed9d3e19"` (`metaSessionIdEqual: true`), `CLAUDE_CODE_SESSION_ID: null` logged (`SKILL_SUMMON_SESSION: null` observed, not logged), observed `sessionDirsAfterFresh: 1`, `sessionDirsAfterResume: 2` (*no committed filesystem snapshot*), `reattached: false`, `resumeState: "UNARMED"`, `model: "gpt-6-luna"` ([p6-codex-reattach-r1.jsonl](probes/u7/logs/p6-codex-reattach-r1.jsonl), [p6-codex-reattach-r1.meta.json](probes/u7/logs/p6-codex-reattach-r1.meta.json)) |
| `P6-codex-reattach` | Codex `0.171.0` headless `exec` then `exec resume <id>` ([p6-codex-reattach-r2.cmd.txt](probes/u7/logs/p6-codex-reattach-r2.cmd.txt)) | 2 | `freshPid: 71421` → `resumePid: 71702`, `_meta.sessionId` / `threadId`: `"01a20054-ada8-7dc3-b7cf-2f0a5423e901"` (`metaSessionIdEqual: true`), `CLAUDE_CODE_SESSION_ID: null` logged (`SKILL_SUMMON_SESSION: null` observed, not logged), observed `sessionDirsAfterFresh: 1`, `sessionDirsAfterResume: 2` (*no committed filesystem snapshot*), `reattached: false`, `resumeState: "UNARMED"`, `model: "gpt-6-luna"` ([p6-codex-reattach-r2.jsonl](probes/u7/logs/p6-codex-reattach-r2.jsonl), [p6-codex-reattach-r2.meta.json](probes/u7/logs/p6-codex-reattach-r2.meta.json)) |

### Interpretation (orchestrator)

pending

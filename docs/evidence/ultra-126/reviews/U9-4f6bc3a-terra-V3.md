# Terra review U9 V3 at 4f6bc3a

- **Gate:** U9 Phase 1 Terra review, slice V3
- **Reviewed SHA:** `4f6bc3a17647901701666b79bdbcfbf3625aa5c1`
- **Reviewer agent + model:** `reviewer-shared` (`openai-codex/gpt-6.1-terra:high`, thinking `high`)
- **Runner receipt:** `pi-reviewer --agent reviewer-shared --timeout 10800 --json`, launched by the orchestrator in herdr pane `w31:p2C`; receipt `status: "completed"`, `exit_code: 0`, `tools: "read,grep,find,ls,bash"`.

Terra's output follows unchanged below the divider.

---

Reviewed SHA: `4f6bc3a17647901701666b79bdbcfbf3625aa5c1`

Verdict: **CHANGES REQUIRED**  
Blocking findings: **yes**

## Findings

- `docs/evidence/ultra-126/PROOF-RUNBOOK.md:225` — **warning**: The handoff instructions ask the person to send session and log paths so the lane can read the files locally, but do not say that the person chooses whether to grant access or what to share. Those files can contain private conversation content. Make access and sharing explicitly subject to the person’s informed choice, and provide a pause or escalation path if they decline. State that private paths and transcripts must not be committed.

## Command output

```text
18:- **Terminal.** Open a new window of a plain terminal app by hand. Not herdr, not tmux, not
50:export CLAUDE_CONFIG_DIR="$PROOF/config"   # throwaway: never your real ~/.claude
60:pause: a resume finds the campaign only with the same `CLAUDE_CONFIG_DIR`, the same `TMPDIR` and
67:shasum ~/.claude/settings.json ~/.claude/plugins/installed_plugins.json > "$PROOF/real-config.before" 2>&1
104:A fresh `CLAUDE_CONFIG_DIR` starts logged out (U7 found this; on macOS the login is keyed to the
105:config directory). Log in there yourself. **Do not copy credential files from `~/.claude`**, and do
106:not let an agent do the login.
113:In the session: `/login`, finish it in the browser, then check `/status` shows you logged in. Note the model and the permission mode you run in. Elicitation forms appeared in the
129:/skill-ultra Work a slice of this repository's open backlog as one campaign: #252 (refresh the committed retrieval index), #35 (forward-compatibility CI matrix), #33 (one harness-agnostic test flow for all doors), #120 (SEP-2640 and MCP conformance), #150 (theme switch by armed mode, spike), #137 (remaining statusline adapters), #208 (a trusted verified_outcome source for stamping), and the four that need my call before any code: #93 (where learned /summon shortcuts live), #29 (reusing the session with --continue), #25 (which baseline slash commands count as essential), #34 (zero-manual-update delivery). Acceptance: npm test and npm run typecheck green for every unit. Work only in this clone, on local branches; never commit to main. Human-only: pushing, opening or merging pull requests, releases, site copy, and anything that touches ~/.claude or user settings. Stop when every unit is done or waiting on me, or when I say stop.
217:shasum ~/.claude/settings.json ~/.claude/plugins/installed_plugins.json 2>&1 | diff "$PROOF/real-config.before" - && echo "real config untouched"
241:throwaway login is removed), then `rm -rf "$PROOF"`.
```

## Verification limits

Reviewed the two requested documents and the brief’s compaction section. Did not independently rerun the handoff’s smoke tests or test counts, or inspect implementation files, which were outside this question’s scope.

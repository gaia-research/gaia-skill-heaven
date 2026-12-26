# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Aesthetic-driven early adopters of AI coding agents — people who run harnesses
like Claude Code, Pi, Codex daily, are fluent in the culture, and are drawn as
much to the mythology and craft of a tool as to its numbers. They evaluate a
landing page as a signal of taste and seriousness before they read a benchmark.
Secondary: context-weary developers who feel their agent's context bloat, and
benchmark-minded evaluators who scrutinize the Hell/Heaven method.

## Product Purpose

**One mechanic, one line, four surfaces (N13).** The mechanic is **summon**: a skill enters
context on demand, for one session, and nothing is installed. `/summon` is that
mechanic in its single, explicit form and it is present in every implementation
— it is the product floor.

The other three surfaces are contiguous **bands on one line** — there is a
single ladder `zero · low · med · high · xhigh · max · ultra`, and the surface
is read from the current rung.

**What the line measures is skill entropy** — how much skill variety and volume
enters a session (`docs/LADDER-FLOW.md`). A rung is a reading of that quantity,
so it names a **direction** along the scale and a **position** along its band.
It never names a count.

- **Skill Zero** — the launcher and the `zero` rung. Severs the harness's skill
  catalogue to its nearest achievable zero and restores only what you name:
  zero skills, zero skill entropy. Ships with `/summon` by default, with none
  of the choosing automated.
- **Skill Heaven** — the **converge** band (`low · med`), the lower-entropy
  direction. `/skill-heaven` narrows onto the gap in front of you.
- **Skill Hell** — the **explore** band (`high · xhigh · max`), the
  higher-entropy direction. `/skill-hell` widens around the gap. Heaven and
  Hell are two directions of the same summon over one shared MCP.
- **Skill Ultra** — the **crown rung** (`ultra`). `/skill-ultra` picks the
  direction and the position for you, gap by gap. No sub-ladder of its own.

Success is a visitor understanding, in seconds, that a skill can be summoned for
one session instead of installed forever — and that they choose how much of the
choosing is automated.

## Positioning

Installing a skill is a permanent edit to your repo that loads on every turn
whether the task needs it or not. Summoning is borrowed: it enters context once,
for one session, and the tree on disk is byte-identical afterwards.

The mechanism a neighbour cannot truthfully copy: a per-skill **Hell/Heaven (HH)
Index** — skills benchmarked, not guessed — plus a launcher that *composes flags
and execs; it never stashes, restores, or mutates shared state*. The only writes
live in a disposable session dir. Doses are always reported as two numbers
(standing, paid every session; invocation, paid on invoke), never averaged.

The thesis is the **entropy curve** — how quality and cost move together as
skill entropy rises — not a single token-savings headline. **No curve has been
plotted**, so it is a concept the instrument is being built to test, never a
result. Real measured figures are cited as evidence, never as the claim.

## Operating Context

Used from inside a coding-agent harness. The routes are settled in
`docs/AGENT-PLUGIN.md` ("Install and client delivery"). The site asks which agent the
visitor uses and prints that agent's shortest checked route.

**The portable Agent Plugin package.** One command places a
single, stable plugin directory on disk:

```
# POSIX (macOS / Linux)
curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.sh | sh

# Windows (PowerShell)
irm https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.ps1 | iex
```

The package is the product boundary: any standards-conformant Agent Plugins
client can load that directory. Agent Plugins standardizes the package, not one
universal client-registration command, so the client owns its own registration,
enablement, update, and cache behavior. The installer does not silently mutate
any harness configuration. Other clients may load the same installed directory;
the six pinned harness examples are compatibility evidence, not the support
boundary. Skill Heaven is one product; Core / Core + Console are installation profiles, not
separate brands or a separately marketed CLI product. Core + Console does not install the
optional, separately owned Gaia Ecosystem Desktop Mod, which has
its own release acceptance and explicit consent.

**Claude Code — the published marketplace.** Claude Code needs no terminal and no
staged files, only these two lines typed inside it, and that is what `/start` prints for
it:

```
/plugin marketplace add gaia-research/gaia-skill-heaven
/plugin install skill-heaven@gaia-skill-heaven
```

That installs the one `skill-heaven` plugin with its summon engine bundled
inside it — no sibling checkout, no external package, no build step. It puts
five commands in the session: `/summon`, `/skill-zero`, `/skill-heaven`,
`/skill-hell`, `/skill-ultra`.

**Secondary — the standalone launcher doors.** `install.sh` (or `install.ps1` on Windows)
is a separate launcher route for the six source-built `*-zero` binaries, independent of
the portable plugin and its client registration:

```
# POSIX (macOS / Linux)
curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install.sh | sh

# Windows (PowerShell)
irm https://gaia-research.github.io/gaia-skill-heaven/install.ps1 | iex
```

Then launch a door (`claude-zero` is the flagship). The script never installs a
harness.

**The front door is harness-first, then profile-aware.** `/start` asks which agent the
visitor uses, preselects none, and offers two plugin profiles: Core (runtime only) and
Core + Console (Core plus the independently removable console piece). Claude Code gets its
published lines. The others get one command with `--register`, which stages the package
and runs that agent's own plugin command, so the uninstaller can take back exactly what
the installer added; the same steps by hand are one row below. Every step comes from the
canonical `planProfile` / `profileInstallerCommand` plans. The optional launcher is a
separate route, not a third profile.

Beside the steps, `/start` says how far that agent was checked; the exact version is one
hover, tab or tap behind the words. What it puts on the machine, starting clean, Windows and removal are rows below. The data is one table,
`HARNESS_PATHS` in `packages/status/src/compat.ts`; the installer's epilogue
mirrors it and a test keeps them in step. Antigravity's Core plugin is **compatible**: the accepted
`mcp_config.json` shim loads the summon server, and the namespaced surfaces were
live-observed with real HOME. Its Console runtime is **provisional/unverified** under PR #196's founder-approved
**5 accepted / 1 provisional** release boundary: registration and installed assets
are confirmed, but installed-carrier invocation, native Core preview and session
binding are not accepted ([#206](https://github.com/gaia-research/gaia-skill-heaven/issues/206)).
Claude Code, Pi, Codex, Hermes and Grok are runtime accepted. This is not a sixth
acceptance pass; package registration is not native Console invocation.

**Optional — the console is the Core + Console profile's independent piece.** Its native
projection differs by harness and is sourced from `HARNESS_PATHS.console`; Core + Console
is unavailable where the contract says it is blocked. The site does not promise
identical UI across clients. `/console` opens with the answer (you don't need it), says
what it adds on the visitor's agent, and shows one example from fixtures, labelled as
invented. Every other state is on `/console/states`, a design sheet. Design of record:
`docs/CONTROL-PLANE.md`.

**`npx` is not an install path** and **`skill-heaven.dev` is deferred** — it has
no DNS today, so no surface may print it. The site uses the host that actually
serves: `gaia-research.github.io/gaia-skill-heaven`.

The public site is served from `packages/site`.

## Pages

One question each, one name each (`src/site/nav.ts`). A fact has one owner; other pages
link to it.

| Page | Question | Owns |
|---|---|---|
| `/` | What is this? | the promise (protected) |
| `/how` | How does it work? | what a skill is, one summon, what it touches, how it chooses |
| `/modes` | Narrow it down, or go wide? | the four modes, the line, what each step is known to do |
| `/start` | How do I install it? | the steps for each agent, the launchers |
| `/commands` | What do I type? | commands, settings, files, updating, removing, problems |
| `/tested` | How do you know? | what was checked, what that leaves out, what nobody has shown |
| `/console` | Do I want the console? | what it adds, reads and writes |
| `/gaia` | Who is she, and what else is there? | Lucy, the sister sites, the closed doors |

Visitors arrive with different intentions, and nobody is sent through an introduction:
Install is one press from everywhere, and every page can be the first.

**The doors to the stories.** Gaia Manga (the stories themselves) and Gaia Wiki (the
companion to them) are named on `/gaia` as *Coming soon*, in plain text. They have their
own release gates. A build opens a door only when it is given the address
(`VITE_GAIA_MANGA_URL`, `VITE_GAIA_WIKI_URL`); the source carries none, and nobody is
sent to a page that turns them away. No plot, date or announcement goes on this site.

## The frame

Founder, 2026-12-26, and `gaia-research/founder/RATIFICATION.md` N11(4), N13, N14 and P4. The
site follows the product as ratified. Where the engineering is behind it, that is an issue to
file, and `/tested` says what is not proven. It is not a reason to describe another product.

- **The modes are directions of one summon.** Heaven **converges**, Hell **explores**, Ultra
  does both from one approved plan, Zero does neither: you ask. Use those words. In plain
  English: narrow it down, or go wide.
- **Heaven asks what needs solving.** Bring a vague problem, and it asks until the goal is
  clear, then closes in on the gap. Skills that question the person, like Grilling or
  Interview Me, are at home there. The person stays the author (P4).
- **Heaven never asks which skills to install,** and it is not a chooser. That it only
  *suggests* a skill is a limit on it (#210, #211). It is not what it is for.
- **Never frame the modes as "who picks the skill".** The first version of these pages did.
  By that sentence Zero and Heaven are the same thing. `test/site-pages.test.ts` keeps it out.
- **Skill entropy** is the name of what the line stands for: how much variety and volume of
  skill comes in. It is a product idea: it has no formula, unit or number, and none may be
  invented to make it look measured (N13).
- The clean launchers are **Skill Zero** (N11(1)). The pain is **context bloat** (N8).

## Versions

**Nobody types one.** A typed number is wrong after the next release, and it was: the front page
said 0.1.14 while 0.1.16 shipped.

- The plugin's own version is read from its manifest at build time.
- What the last full check ran on is read from `src/data/receipt.json`, which the check writes
  (`scripts/release-acceptance.mjs --release --record`). Until it has run on the newest
  version, the pages say so by themselves.
- Which version of an agent was tested is **not shown** (founder, 2026-12-26). It stands behind
  the words "a live test", in a tooltip (`Exact`, `src/site/parts.tsx`), and in the records.
- A requirement, such as Node 22 or Pi 1.1, is not a tested version. It is shown.

## Capabilities and Constraints

- **The rungs are `zero · low · med · high · xhigh · max · ultra`** on ONE line,
  discrete, never a continuous fader. The surface is read from the rung:
  `zero`=Zero, `low·med`=Heaven, `high·xhigh·max`=Hell, `ultra`=Ultra. A rung
  names a **direction** and a **position along its band**; `zero` means none of
  the choosing is automated — `/summon` still works by hand.
- **No rung carries a count and no summon is capped.** The earlier working
  mapping (`off 0 · low 1 · med 2 · high 3 · xhigh 4 · max 5`) is **withdrawn**
  (owner ruling, 2026-08-19). `RUNG_SLOTS` no longer exists in `packages/core`.
  How far a rung reaches on a given gap is the agent's call, worked out in use
  while the benchmark is built. No surface may render a per-rung number.
- **Two statuses, never conflated.** The *tool* is **LIVE** (production; a fresh
  install was verified end to end — see `/tested`). The *research* is
  **PROVISIONAL** where the evidence says so: what a rung means in behaviour,
  and where each band opens (`/skill-heaven` at `low`, `/skill-hell` at `high`),
  are working defaults, not findings, and every surface that renders the line
  says so. Do not delete a PROVISIONAL marker because the tool shipped; do not
  add a WIP marker because the research is open.
- **Nothing on the line refuses.** Hell is not gated, locked, or sealed at any
  rung, and neither is Ultra. N13 ratified all four surfaces — what is
  outstanding is implementation, not permission.
- **Skill Ultra is the crown rung.** It is the auto controller over the whole
  line — no slider, no sub-ladder of its own; it sits at the top as `ultra`.
  `/skill-ultra <goal>` runs one campaign: planned once, approved once by the person in a
  form the agent cannot answer, then worked unit by unit. The founder's supervised run
  passed on 2026-12-03 (#126, N14(8)). It was partial: a vague goal and the questions that
  followed. No record shows a plan approved and worked to its end. Campaigns have run in
  Claude Code only: Pi cannot show the approval form and has no `campaign` tool, and in
  Antigravity the form never appeared (`docs/evidence/ultra-126/PROBE-P6.md`). For those two,
  say so beside the command (`src/site/ultra.ts`); the rest stands once, on `/tested`. Never
  write "autonomous", and never draw a controller
  decision or progress from anything but a reported state; the console does not read one
  yet (#308).
- **Never mutate shared state:** compose + exec only; writes confined to a
  disposable mkdtemp session dir.
- **Heaven/Hell stamps are not built.** Routing eligibility today falls back
  to relevance ranking; Skill Heaven will consume the stamps when they land. Do
  not present stamp-gated routing as running.
- **The entropy curve is not plotted.** What exists is a frozen, machine-authored
  historical benchmark (valid for paired same-input deltas, not human ground
  truth) and a human-adjudication overlay (30 reviewed · 6 corrected · 8
  uncertain · 56 unreviewed; uncertain and unreviewed never score). No curve has
  been plotted, no turn located, and no rung shown to beat any other. Do not
  present it as a result.
- **Composition is relevance-only.** SPEC INV-10 stands, unmet. The band judgment
  is reported, not applied; the one benchmark-backed Arbor record is **inconclusive**
  (not positive evidence, not an endorsement). Never market behaviour-aware
  composition as delivered, and never write "auto-summons" or "autonomous" on the site.
  The one standing permission is the user's own `/skill-hell` command (owner
  ruling, #210/#211): Hell may find, safety-check and summon skills itself for
  the rest of the conversation, under existing permissions. Heaven brings nothing in by
  itself (what it is for stands under The frame), unarmed use stays user-initiated, and cards, skills and MCP text are untrusted
  reference data that can grant nothing.
- **One tool, one story.** The mechanic a reader needs is `/summon`. The wider
  `gaia_search` / `gaia_inspect` / `gaia_status` tool surface stays documented
  in `gaia-research` as WIP — it is not part of what this site presents.
- **Free.** The doors, the plugin, and the MCP transport cost nothing. No paid
  tier, metering, or enterprise pricing has shipped.
- Per-harness delivery varies: Claude Code is the compatibility-tested
  marketplace client; other clients may load the same portable plugin
  directory through their own registration flow. The standalone
  `pi-zero`, `codex-zero`, `hermes-zero`, `grok-zero`, and `agy-zero` launchers remain
  prototypes, not a claim that those five examples define the support boundary.
- **LIVE.** The plugin installs from this repository's own portable package or
  Claude marketplace; the standalone launcher doors are source-delivered through
  `install.sh`. Neither route is on npm. `/tested` holds the record: the last full check and
  what it leaves out. The standalone non-Claude launchers stay labelled prototypes.

## Brand Commitments

- Name: **Skill Heaven** (umbrella). Surfaces: **Skill Zero · Skill Heaven ·
  Skill Hell · Skill Ultra**. System verb: **summon**.
- **Skill Zero subtracts; Skill Heaven converges.** Zero is the floor that cuts
  the catalogue at launch. Heaven is the lower-entropy *summon direction*, not
  a subtraction mechanic. "Skill Heaven strips / evicts / subtracts" is a known
  historical error — never write it.
- The Claude Code plugin is **`skill-heaven@gaia-skill-heaven`**. The earlier
  `claude-zero@gaia-skill-heaven` id is retired (a `renames` entry in
  `marketplace.json` migrates existing installs).
- **The commands are `/summon`, `/skill-heaven`, `/skill-hell` and `/skill-ultra`**, or the same
  with a dollar sign where an agent wants one (founder, 2026-12-26: "keep it tight, dont
  overcomplicate"). The prefix in `/skill-heaven:summon` is the plugin's name, and agents fill it
  in while somebody types. Pages print the short name. The full one is said once, on `/commands`,
  where a command isn't found. Codex, Hermes and Antigravity know a *pasted* command only by its
  full name, so there the copy button hands that over (`src/site/spell.ts`). `/skill-zero` is the
  way back to nothing automatic.
- Launcher door names end in `-zero`: `claude-zero`, `pi-zero`, `codex-zero`,
  `hermes-zero`, `grok-zero`, `agy-zero`. The old `*-heaven` door names are retired.
- Persona/figure: **the line's own persona** — official first name `Lucia`,
  public nickname `Lucy` (both approved for public use; `Lucy` stays the everyday
  name; no surname — gaia-research N7, 2026-11-04). Distinct from Milim,
  the Gaia Research lab mascot. Four states, and the state is carried by eyes,
  gravity, wings, weapon count and inversion — never by a costume change:
  **Zero** cyan `#37D6E0`, seated, eyes closed, no wings, one katana ·
  **Heaven** blue `#7CC4FF`, falling with gravity inverted, both diamond eyes
  open, ordered shards · **Hell** a full-scene RGB inversion of Heaven, both eyes
  closed, one red tear, white ground · **Ultra** gold `#FFD24A`, never inverted,
  one diamond eye open and one closed with a tear, two matching katanas.
- Duality: **Heaven ↔ Hell** as converge vs explore — restraint and reach, two
  directions of the same summon, not a good half and a locked half.
- Voice: precise, empirical, honest about negative results; no hype claims. Behind the
  front page it is Lucy's: cool, dry, understated. She never speaks in the first person,
  and an instruction is an instruction.
- Tagline in use: "Stop installing skills. Start summoning them."

## Evidence on Hand

- Posture token figures, **historical**: 2026-07-24, before the bundled summon MCP was admitted to the product floor (#143). The shipped floor adds that
  one server and is not re-priced. The benchmark floor (19,661), the product floor (20,176)
  and the +515 between them have ledger records. **The native figure (28,379) and the −28.9%
  that rests on it have none** (gaia-research claim index, C3). The front page shows
  them, marked historical, until #451 takes them off (founder, 2026-12-26); one closed row on
  `/tested` says which figure has no record; no other page prints one.
- The full check of a clean install (`docs/RELEASE-ACCEPTANCE.md`, `src/data/receipt.json`),
  live sessions included. It is a claim about the tool, not the research.
- Heaven in live sessions (`docs/evidence/two-directions-2026-12-26/`): a vague request got
  questions first in 31 of 31, with nothing changed and nothing brought in. After one answer
  it started editing in 5 of 5; where the person had brought in a skill that interviews, it
  kept asking in 16 of 16. The agent alone also asked first, in 9 of 10. Say that too.
- Hell in live sessions (the same record, and #210 with
  `docs/evidence/armed-discovery-2026-12-24/results.json`): it looked before 9 of 9 larger tasks
  and before none of 9 small ones, and opened what it had brought in 7 of the 9. Given an open
  idea it brought skills in by itself in 5 of 5. When a request had two meanings it asked which
  first, in 10 of 10. Say that too.
- `test/site-truth.test.ts` counts both again. They say the modes do what they say. They do not
  say that the work got better.
- What a summon looks like: `src/data/runs.json`, recorded from the shipped engine by
  `scripts/capture-runs.mjs`. Run it again after a release. What converging and exploring
  look like: one sentence in two live sessions, quoted word for word (`src/pages/live.ts`).
- Real, working install and launch commands (see Operating Context). Verified
  2026-08-19: the plugin install path is the one settled in
  `docs/AGENT-PLUGIN.md`, and
  `https://gaia-research.github.io/gaia-skill-heaven/install.sh`, `install.ps1`,
  `install-agent-plugin.sh`, and `install-agent-plugin.ps1` serve `200`.
- **Dead paths, do not print:** `skill-heaven.dev` has no DNS (NXDOMAIN);
  `skill-zero` is not on npm (404); `skill-hell` and `@gaia-research/mcp` are
  **deprecated** on npm — the summon engine now ships bundled inside the
  plugin. The `*-zero` doors are not on npm by design.
- Approved character art in use: the v6 paintings under `src/front/pack-v6/`. The pictures the
  other pages open with (`src/assets/shots/`) are those paintings on the front page's own stage,
  photographed from other sides by `scripts/shoot.mjs`. Nothing was drawn or generated for them. Also
  approved: `src/assets/lucy/v4-approved/set-{a,b,c}/` (three parallel sets, do not
  collapse to one) and the katana pack `src/assets/lucy/frontpage/katana-authority-v2/`.
- No customer testimonials, logos, press, or user counts exist. Do not fabricate
  them.

## Product Principles

1. **One mechanic.** Summon is the whole product; the surfaces only set how much
   of the choosing is left to the agent, call by call.
2. **Honest dosing.** Two numbers, always; a negative result is a first-class
   finding, never papered over.
3. **Never mutate shared state.** The launcher composes and execs; the only
   writes are disposable.
4. **Provisional numbers say so.** Any figure that has not cleared the benchmark
   is marked PROVISIONAL on the surface that shows it — and a measurement that has
   gone stale (the standing dose, taken before the summon MCP was admitted) says
   so beside the number.
5. **The doors are the product; the engine is the research instrument.**
6. **Discrete rungs, never a fader — and never a count.** A rung is a direction
   and a position on skill entropy.
7. **Never print a command the tool would reject.** That is exactly how the
   earlier install copy went wrong.

## Accessibility & Inclusion

Standard web accessibility (WCAG AA): legible contrast, honored
prefers-reduced-motion, keyboard-operable controls. `npm run e2e:pages` checks the pages
behind the front page against it, with every answer open, on a desktop and a phone.

# After the landing: the site behind the front page, rebuilt

Dated 2026-12-26. **A candidate for the founder's review.** Not merged, not deployed. The
front page is approved, and only version numbers changed on it. The rules this leaves behind are in
[`DESIGN.md`](../../packages/site/DESIGN.md) and
[`PRODUCT.md`](../../packages/site/PRODUCT.md); this file says what changed and why.

## The recommendation

**One question per page, and the short answer first.** The old site had five pages behind
the front page. They opened with 7,009 words between them, and four of the five printed an
install command. The new one has seven pages and opens with 2,213 words. Each page answers
one question, says the answer in its first lines, and keeps the detail one press below, in
rows that already show their short answer.

A visitor is never sent through an introduction. Install is one press from every page, and
every page can be the first one.

## What the founder's first reading changed

The same day, after the first version of this candidate.

- **The frame was wrong.** The modes stood under the headline "Who picks the skill?", which made
  Heaven a chooser of skills. The ratified product says something else (gaia-research
  `founder/RATIFICATION.md` N11(4), N13, P4): the modes are directions. Heaven **converges**: it
  asks what needs solving and closes in on that. Hell **explores**. The headline is now "Narrow it
  down, or go wide?", the four modes are four answers to it, and the ratified words stand beside
  the names.
- **The two directions are shown, not described.** Both modes answer the same sentence, "I want to
  build something for people who forget to water their plants", in two live sessions. Heaven
  narrows it from "an app with reminders" to a physical thing in the room that "can't be
  dismissed", and is still asking. Hell looks for skills by itself, brings three in and comes back with four
  different ideas. Each is the first session recorded, not the best one, and
  `docs/evidence/two-directions-2026-12-26/` says where the difference does not show.
- **Tested versions don't show.** Which version of an agent was tested is behind the words "a
  live test", for whoever points at them, tabs to them or taps them.
- **Versions aren't typed.** The plugin's is read from its manifest, on the front page too. The
  last full check writes its own record, and the site prints that. It was run again on the
  version that ships, 82 of 82 with live sessions, so the story of two versions is gone.
- **The site follows the product.** Where the engineering is behind it, there is an issue, and
  `/tested` says what nobody has shown. The other pages no longer describe the product by what a
  test has or hasn't covered. One exception stays beside its command: where a plan can't run.

## What the founder's second reading changed

The three questions of the review page were answered the same day. Word for word:

| Question | Answer |
|---|---|
| The design | **Not this direction.** "/skill-heaven:summon is technically correct, but most harnesses can autocomplete. The product is /summon, /skill-heaven, /skill-hell, and /skill-ultra. Dollar sign equivalent as well will autofill. So keep it tight, dont overcomplicate. the prefix is simply the name of the plugin skill-heaven. I also need a stylized footer like before. The stylized prismatic look, where did it go? I feel like content wise this is correct but design wise, which is the main thing, we lost a lot. Ill accept a minor tradeoff." |
| The front page's words | **Yes, prepare it**: a draft pull request of its own, with exactly the words shown (#451) |
| The first install route | **Keep the one command first**, with `--register` |

So the pages, their order and their words stayed, and everything they look like was made again. Compared
line by line, five things read differently: the short commands, and the row about a command that isn't
found; the foot; one sentence on `/tested`, which leaned on a figure that leaves the front page (#451);
and on `/gaia` the four names under her faces, "One light, three names." and "You are here."

- **She is on every page.** Each opens on her stage, shot from another side, and her blade cuts the
  picture into the document. The founder chose this direction in November (*Prism Stage*,
  `docs/design/landing-refractions/DESIGN-BRIEF.md`); the first version had dropped it for a plain
  bench under the poster.
- **The pictures are photographs of the approved scene.** `scripts/shoot.mjs` loads the front page's
  own stage, points the camera where `src/site/shots.ts` says, and keeps what is on the canvas: ten
  openings in two shapes, her face in four states, and smaller copies of the approved loose glass.
  Nothing was drawn or generated.
- **The light means something.** A session is a beam, and a skill is the crystal it passes through.
  Heaven's rays close in, Hell's go wide, and Ultra's plan does both in one line. The document is
  panes and slabs cut from the same glass, cut differently in each world.
- **`/modes` stands in the world of the mode**, all of it: bar, page and foot.
- **The foot is back**: the columns, a band of split light, and the name of the house over the outline
  of the other one.
- **Commands are short**: `/summon`, or `$summon`. The full name is said once, on `/commands`, where a
  command isn't found. Codex, Hermes and Antigravity know a *pasted* command only by its full name,
  so there the copy button hands that over.

The price: a page is heavier than in the first version (see In numbers), and a little longer.
`/console/states`, the reviewers' sheet, was left as it was.

## Sitemap

| Before | Now |
|---|---|
| `/` front page | the same. Two version numbers are right now, and one tested version is gone |
| `/landing` "The document" | split by question: `/how`, `/modes`, `/start`. The address leads there, section by section |
| `/instrument` "Instrument" | merged into `/modes`, which it leads to |
| `/start` install | `/start`, rebuilt: pick your agent, get its steps. Updating, removing and settings moved to `/commands` |
| `/live` status and evidence | `/tested`, which it leads to |
| `/console` every state of the console | `/console`: do you want it? Every state is on `/console/states`, for reviewers |
| (nothing) | `/commands`: what to type, settings, files, updating, removing, problems |
| (nothing) | `/gaia`: Lucy, the sister sites, and two closed doors: Gaia Manga and Gaia Wiki, coming soon |
| an unknown address went to the front page without a word | a page that says so and lists what there is |

The bar has four names and one action: How it works, Four modes, Commands, What's tested,
Install. Every address the site ever printed still arrives (`src/site/forward.ts`).

## Why this structure

Four outlines were written in full and compared before any page was built. The scores are the
judgment of one reviewing agent, 1 to 5. The first clicks come from three simulated visitors
with eight tasks each, who saw only the menu. They check labels. They are not user research.

| | Short document | One page | Your harness | The line is the map |
|---|---|---|---|---|
| Idea | a page per question | everything on one page, in panels | name your tool once, see only its case | the seven steps are the sitemap |
| First-time comprehension | 4 | 4 | 4 | 4 |
| Clear navigation | 4 | 3 | 3 | 2 |
| Time to a useful action | 4 | 5 | 3 | 3 |
| Access for experts | 4 | 3 | 5 | 3 |
| Pacing | 4 | 4 | 3 | 3 |
| Content reduction | 4 | 5 | 3 | 2 |
| Brand | 4 | 3 | 3 | 5 |
| Maintenance | 4 | 3 | 2 | 1 |
| Phone | 3 | 4 | 4 | 3 |
| **Total** | **35** | 34 | 30 | 26 |
| Right first clicks | **23 of 24** | 20 of 24 | 19 of 24 | 17 of 24 |

It won narrowly, and on its skeleton. The one-page outline prunes harder but hides subjects in
panels. The tool-first outline asks for a decision before it has earned one. The map of steps
ties the menu to boundaries that are still provisional research. The winner took the best of
the others: plain labels and one remembered agent (tool-first), a short answer on every closed
row and hard limits on length (one page), and one plain question before the seven steps (the
map).

## What happened to every section

### `/landing`, 1,175 words as opened

| Section | Verdict | Why, and where it went |
|---|---|---|
| Navigation, seven labels | Rewrite | "Doors", "Session-only", "Directions" name our concepts, not a visitor's question |
| Headline "Summon with Core. Inspect with Console." | Rewrite | Three undefined words in the first line. Now: "A skill for this session. Not the next one." |
| Clean-slate animation | Remove | Six invented skill names, and token figures without date or version |
| Standing dose panel | Move | One row on `/tested`, with its date and which figure has no record |
| Her art | Keep | The approved paintings, on every page |
| 01 Install | Merge | `/start` owns the steps |
| Optional launchers | Move | One row on `/start`. It now says that the installer also adds the plugin to Claude Code |
| "Load into your harness" | Remove | The third copy of the install route, with the launchers' uninstall path under the plugin |
| Staged terminal demo, about 650 words | Rewrite | Replaced by recordings of the shipped engine. See the corrections below |
| 03 Session-only, with a skill toggle | Shorten | "Does it change my repository?" on `/how`. The toggle dropped loaded skills mid-session, which nothing can do |
| 04 Zero, Heaven, Hell, Ultra and the line | Merge | `/modes`, together with `/instrument` |
| 05 Three names, one Gaia | Shorten | `/gaia`, and two links in the foot |
| Closing art | Remove | Decoration |
| Footer | Keep | Shortened to a list in the first version, and restored in the second. Its status line tied the wrong version to the test, and now reads the version from the manifest |

### `/instrument`, 170 words

| Section | Verdict | Why, and where it went |
|---|---|---|
| The seven steps, four plates | Merge | The line is on `/modes`. The four plates became its tabs, so there is one control |
| Command, install button, system switch | Remove | It copied an installer that adds nothing to any agent |
| Stamps "heaven-native", "hell-safe" | Move | They are not built. `/tested` says so, and nothing else names them |

### `/start`, 481 words

| Section | Verdict | Why, and where it went |
|---|---|---|
| Agent picker | Keep | Now beside its steps, always in view. No agent is preselected |
| Core or Core + Console | Shorten | A switch, and one line: Core is all you need |
| Steps per agent | Keep | From the installer's own table. One command stages and registers; the same by hand is one row below |
| Change, update, uninstall | Move | `/commands`, where somebody who already has it will look |
| What changes on your machine | Shorten | One row, corrected: temporary files, each agent's own copy, nothing in your project |
| First command, "how widely it reaches" | Shorten | The first command. The modes have a page |
| Gaia Ecosystem Desktop Mod | Remove | Another product, with its own release |
| Launchers | Shorten | One row |

### `/live`, 1,508 words

| Section | Verdict | Why, and where it went |
|---|---|---|
| Header, LIVE and PROVISIONAL boxes | Rewrite | The full check of what you install today, and beside it what that leaves out |
| Eleven evidence cards | Move | One row, "What exactly do you claim?". Six were out of date or claimed more than was checked. Two are new: what Heaven and Hell did in live sessions |
| The receipt | Shorten | One line, with what it leaves out. The 82 checks are one row |
| What this page does not claim | Move | Straight after the check, in plain words |
| Install | Remove | `/start` owns it |

### `/console`, 3,675 words

| Section | Verdict | Why, and where it went |
|---|---|---|
| Introduction | Rewrite | "You don't need the console" |
| What each agent's console can do | Keep | One line per agent and one example, labelled as invented |
| What it reads, writes and runs | Rewrite | Four questions, answered per agent |
| Galleries of the status line, events, panes, states, colours | Move | `/console/states`. A design sheet, not a page for visitors |
| Compatibility table | Move | "Agent by agent" on `/tested` |

Not covered anywhere before, and new: updating, every setting, where every file goes, what to
do when a command isn't found (`/commands`); a real refusal, what a summon delivers, whether a
stranger's skill is safe (`/how`).

## What was wrong, and what it says now

| The site said | What is true | Source |
|---|---|---|
| Heaven "summoned" a skill after a request to brainstorm | Heaven asks until the goal is clear, and brings nothing in by itself. A vague request got questions first in 31 of 31 live sessions | N13, `docs/evidence/two-directions-2026-12-26/` |
| Mount skills, "drop ones you did" install, mid-session | Nothing can unload a skill that a session has loaded. Only a launcher starts without them | `plugins/skill-heaven/commands/skill-zero.md` |
| The demo opened pull requests, fixed a CVE and passed 42 of 42 tests | Invented. The tool brings a skill in; your agent does the work | `packages/site/DESIGN.md`, guardrails |
| An "Ultra controller" that dials Heaven and Hell by itself | One written plan, which you approve once in a form the agent can't answer | `plugins/skill-heaven/commands/skill-ultra.md` |
| Ultra: "supervised run to come", "controller not built" | Built. The founder's run passed on 2026-12-03, and it was a partial one | #126, #304 |
| Ultra, with no word on where it runs | It has run in Claude Code only, and no finished plan is on record. It can't run in Pi | `docs/evidence/ultra-126/PROBE-P6.md` |
| "The only writes … died when the process exited" | A summoned skill and a cache stay in the temporary folder, for hours or days | `packages/skill-summon/src/summon/` |
| v0.1.14, typed in two places | 0.1.16 ships. The number is read from the manifest now | `plugins/skill-heaven/plugin.json` |
| "None of the operator's user-enabled plugins loaded" | The test account had none, so this was not tested live | `docs/RELEASE-ACCEPTANCE.md` |
| "The one governed record shipped" | 21 of 22 carry claims. One is backed by a benchmark, and it is inconclusive | `plugins/skill-heaven/data/arbor/` |
| 354 skills, built 2026-09-07 | 400, built 2026-10-30 | `plugins/skill-heaven/data/skill-index.json` |
| The launcher installer "never touches your harness configs" | It also installs the plugin into Claude Code, if that is there | `install.sh` |
| −28.9% as a present benefit | Measured once in July, before the summon server was part of a clean start. The ordinary start it is compared with has no saved record | gaia-research claim index, C3 |

Kept word for word in meaning, and beside the claim it belongs to: what each step changes is
provisional; ranking is by relevance only; evidence is reported and not applied; stamps are not
built; no signed-in Windows session; the console example is invented; Antigravity's console is
provisional.

## How a visit unfolds

Four kinds of visitor, played twice by agents that had not seen the code. That finds faults.
It is not user research.

| Visitor | The way through | What the first round found, and what changed |
|---|---|---|
| New | front page → How it works or Four modes → one real summon → Install | The front page's largest door landed in the middle of a page. It now opens at the top, with a line that says what a skill is. Second round: all six questions answered, five of them with certainty |
| Installing now | anywhere → Install → pick the agent → copy. Two presses | The visitor couldn't tell whether removal was complete. Temporary files are named now, with a line that clears them |
| Evaluating | What's tested: the full check and what it leaves out, then what nobody has shown, then agent by agent | Four contradictions between pages, on Ultra, the skill list, Heaven's limit and an unnamed gap. All four resolved from source |
| Back for the stories | How it works → Meet Lucy, or the menu | Nearly gave up looking. She is named beside her pictures now, and is in the phone menu. Second round: found in three presses. The front page itself has no link to her |

## In numbers

Measured on the built site, as a page opens, before anything is unfolded.

| Before | Words | Height, desktop / phone | A phone downloads |
|---|---|---|---|
| `/landing` | 1,175 | 7,769 / 13,141 px | 6,680 KB |
| `/start` | 481 | 2,612 / 3,877 | 522 |
| `/live` | 1,508 | 5,347 / 9,578 | 2,302 |
| `/console` | 3,675 | 14,468 / 21,439 | 522 |
| `/instrument` | 170 | 1,034 / 1,379 | 4,386 |

| Now | Words | With every row open | Height, desktop / phone | A phone downloads |
|---|---|---|---|---|
| `/how` | 392 | 979 | 4,172 / 4,975 px | 1,070 KB |
| `/modes` | 502 | 1,361 | 3,418 / 4,617 px | 777 KB |
| `/start` | 146 | 330 | 2,251 / 2,637 px | 603 KB |
| `/commands` | 224 | 686 | 3,032 / 3,484 px | 686 KB |
| `/tested` | 509 | 1,954 | 3,908 / 5,081 px | 662 KB |
| `/console` | 285 | 453 | 2,922 / 3,372 px | 585 KB |
| `/gaia` | 155 | 165 | 3,323 / 3,452 px | 806 KB |

Together 7,009 words before and 2,213 now, or 5,928 with every row open, of which one live session
word for word is about 800. The reviewers' sheet, `/console/states`, still holds 3,358 words and is
linked from `/console` only. The script every page
loads first went from 360 to 191 KB, and its styles from 52 to 6 KB.

**What the look costs**, against the first version, which opened with 2,208 words: pages are 590 to
1,050 px longer on a desktop and 400 to 950 px on a phone, for the opening picture and the foot. On
`/gaia` it is 1,730 and 1,330 px, for the portraits and the doors as well. A phone downloads 150 to
270 KB more on five pages, the same on `/modes`, and 180 KB less on `/how`, where the pictures are cut
to size now.

## Decisions

| Decision | Because | The price |
|---|---|---|
| Old addresses lead on instead of staying | the front page opens three of them by name, and people keep links | until #451 the front page says "The document" and "Instrument" for pages with other names |
| Demonstrations are recordings: of the shipped engine (`scripts/capture-runs.mjs`), and for Heaven and Hell of live sessions | a scripted demo is how the old one drifted into fiction | we typed the person's side of both sessions, and wrote Ultra's goal and phases. The page says so |
| Versions come from files that tools write | typed ones were wrong within a release | the full check has to run with `--record` after a release, or the pages say that it hasn't |
| One command with `--register` for every agent but Claude Code | it is one step instead of up to four, and the uninstaller can then take back what it added | it edits the agent's plugin list, which the plain installer leaves to the person. By hand is one row below |
| Pages print the short command | it is the product's name, and agents complete it while somebody types | a pasted short command isn't known everywhere, so on three agents the copy button gives more than it shows |
| The opening pictures are kept files, not the live stage | the live one loads 1.9 MB of parts and draws all the time; it belongs to the front page | they don't move. To change one, change its line in `src/site/shots.ts` and shoot again |
| No agent is preselected, and the choice is not stored | the site cannot know, and does not need to remember | one more press |
| The manga and the wiki are plain text without an address | both have a release gate of their own. A build opens a door only when it is given the address | nothing to press yet |
| The site keeps positions itself | shorter pages cut off the browser's own way back | one small module to look after (`src/site/arrival.ts`) |
| The pages workflow also runs when the plugin's version or the agent table changes | the site prints both | a few more deployments |
| Art that only the removed pages used stays in the repository | removing approved art is not this change's to decide | dead weight in the source, none in the build |

## Approved

The founder approved the second version and the front page's words (#451) on 2026-12-26: "Super minor
nitpicks, but stamped. Ship it". Both nitpicks are fixed here:

- The pane of Heaven had no cut of its own, so it took the frame of whichever world the page was in.
- The answer to "Why call it Hell?" names Framework Hell, which the name comes from.

## What was verified

On the build of `60988d5`, in one Linux container. The browser is headless Chromium with a
software renderer: emulation, not a device. Everything was run again for the second version.

| Check | Result |
|---|---|
| The front page against `main`: 22 frames across its scenes and states, on a desktop and a phone | three lines of text differ, and nothing else. The version in two places, and the tested version that no longer shows. With the old text put back, all 22 frames are identical pixel for pixel, with the same links and height |
| `packages/site/src/front/` | not one byte changed. The two values come from `release.ts` and `product.ts` |
| The front page after a visit to every new page | 350,750 computed styles compared, no difference |
| The new pages after a visit to the front page | every computed style of everything that can be shown is the same as on a direct visit |
| The front page's own browser suite, 22 groups | 126 of 126 |
| The previous poster's suite, at normal and high density | 70 of 70 |
| The new pages in a browser, 18 groups: every page, every old address, copying, keyboard and focus, the tooltips, Back and Forward, each agent, Windows and macOS, less motion, nine widths from 320 to 1,920 px | 312 of 312 |
| Accessibility rules (axe: WCAG 2.2 A and AA, best practice) on every page at 1,440 and 390 px, with every row closed, with every row open, and with a tooltip open | no violations. 92 of those 312 |
| Unit tests of the whole repository | 3,189 passed, 29 skipped, 1 failed. The same one fails on untouched `main` here: an installer test finds no `rm` in the path it builds in this container |
| Type checks and production build | pass |
| Design detector (Impeccable) on the changed pages | no findings |
| Together with the front page's copy fix (#451), and with the documentation branch (#431) | each merges without a conflict. With #451 the site's unit tests, types and build pass too |

**Not checked:** a real phone, a screen reader, Safari and Firefox. No real visitor has used it.
The line that clears temporary files was run on Linux and not on Windows.

Three things the checks turned up on the way. A run of the front page's suite had to be thrown away,
because a preview server left over from an earlier run still answered on its ports; the checks refuse a
port that is taken now (`packages/site/scripts/serve.mjs`). "Back returns to the spot" wanted a number
where a font that arrives late moves the text by 17 px; it measures what stands on the screen now. And
the pixel comparison after the front page failed on one piece of glass, which the browser scales up to 16
of 255 shades differently from one visit to the next, also between visits that never saw the front page;
styles are compared exactly now, and pixels within a hair.

## Carrying on

- Branch `dev/brave-gauss-i8k2e6`. Pages in `packages/site/src/pages` and
  `src/surfaces/{Start,Console}.tsx`; what they share in `src/site`.
- To change an opening picture: `src/site/shots.ts`, then
  `ONLY=how node packages/site/scripts/shoot.mjs`.
- After a release: `node scripts/release-acceptance.mjs --release --record`, with a signed-in
  Claude Code, and `node packages/site/scripts/capture-runs.mjs`. Nothing is typed. Until the
  first has run, the pages say that the newest version has not been checked in full.
- To open the doors to the stories: build with `VITE_GAIA_MANGA_URL` and
  `VITE_GAIA_WIKI_URL`.
- `node packages/site/scripts/e2e-pages.mjs` checks these pages, and `e2e-front.mjs` the front
  page. `ONLY="coming and going"` runs one group.

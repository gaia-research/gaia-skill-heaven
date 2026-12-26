# @gaia-skill-heaven/site

The public site of Skill Heaven, served at
[gaia-research.github.io/gaia-skill-heaven](https://gaia-research.github.io/gaia-skill-heaven/).
It is separate from the engine (`packages/core`) and the launchers (`packages/*-zero`).

What it says and may not say is in [PRODUCT.md](PRODUCT.md); how it looks and why is in
[DESIGN.md](DESIGN.md).

## Where things are

| Folder | What is in it |
|---|---|
| `src/front/` | the front page, protected: it changes only with the founder's word |
| `src/pages/`, `src/surfaces/{Start,Console}.tsx` | the pages behind it, one question each |
| `src/site/` | what those pages share: the frame, the list of pages, commands, rows, the remembered agent, where old addresses lead |
| `src/release.ts`, `src/product.ts` | the facts the pages print |
| `src/data/` | what tools wrote, never edited by hand: the shipped engine's answers (`runs.json`), the last full check (`receipt.json`) |
| `src/variations/`, `src/lucy-scene/` | the previous poster, whole, behind `?cover=gold` |
| `src/surfaces/ConsoleStates.tsx`, `src/console/` | every console state on one sheet, for reviewers |

## Run

```bash
npm -w @gaia-skill-heaven/site run dev      # dev server on :5178
npm -w @gaia-skill-heaven/site run build    # production build → dist/
npm -w @gaia-skill-heaven/site run preview  # serve the build
```

## After a release of the plugin

Nobody types a version. Every page reads the plugin's from `plugins/skill-heaven/plugin.json`
when the site is built. Two commands bring the rest up to date:

1. `node scripts/release-acceptance.mjs --release --record`: the full check, with a signed-in
   Claude Code. It writes `src/data/receipt.json`. Until it has run, the pages say by
   themselves that the newest version has not been checked in full.
2. `node packages/site/scripts/capture-runs.mjs`: records the engine's answers again. It
   uses the network and no account.

## Checks in a browser

Not run in CI: they need a browser. Playwright is not a dependency; set `PLAYWRIGHT_MODULE`
or have it in a normal or global install. Build first, and run them from this folder.

| Command | Checks |
|---|---|
| `npm run e2e:pages` | the pages behind the front page: addresses old and new, focus, the way back, the phone menu, copying, the install steps against the shipped table, the modes by keyboard, the closed doors, widths from 320 to 1920, and accessibility rules when `axe-core` is found (`AXE=path/to/axe.min.js`) |
| `npm run e2e:front` | the front page: loading, the first cut, keyboard, touch, less motion, the door and back |
| `npm run e2e` | the previous poster's atmosphere (below) |

## Opening the doors to the stories

`/gaia` names Gaia Manga and Gaia Wiki as *Coming soon*. When a release is authorised, build
with its address in `VITE_GAIA_MANGA_URL` or `VITE_GAIA_WIKI_URL`. Do not write either
address into the source.

## Lucy Live (Rive)

Lucy's live character comes from `gaia-research/lucy`, which owns the rig. Its combined four-state `.riv` is imported here:

```bash
node packages/site/scripts/import-lucy-live.mjs ~/lucy   # -> public/lucy-live/<sha>/ + src/lucy-scene/rive/lucyLiveManifest.ts
```

- `src/lucy-scene/rive/LucyRiveFigure.tsx` mounts the character in Hero A's figure frame, over the v5 master. It takes the same per-state framing.
- `createLucyCharacter.ts` implements the `LucyCharacter` contract. Heaven's images are embedded in the file. The other states' images are fetched after the first frame.
- **The entrance** (`src/lucy-scene/entrance/`): a full-screen loading screen in front of Hero A while the live figure arrives (Gateway: the halo ring closes by bytes, the four worlds light on the ring as they become switchable, then the house impact frame and a cut). READY = fonts + the figure file parsed and Heaven's first frame + Ultra's core tier + the Heaven master decoded + two settled frames. If READY comes within 300 ms it never paints. `Skip · enter now` (also `Esc` / `S`) goes straight to the v5 masters for the session, with no storage; a Rive failure shows the problem and the recovery inside the ring. `?entrance=off` keeps the small in-figure veil instead.
- **Load order:** the figure file is fetched with byte progress and handed to the runtime as a buffer. Ultra's sidecars are fetched in parallel from the moment the figure request starts, in two tiers: **core** (body, aura, hair, eyes, tear) makes the state switchable, **effects** (haze, arcs, glints, energy) bind as they land and appear. Hell and Zero follow. Decodes are spread across frames. Only the Heaven master is preloaded at module load; the other masters follow the cut.
- **Fallbacks:** under `prefers-reduced-motion: reduce`, on WebGL2 failure, after Skip, and with `?lucy=static`, the master is all that shows: one figure per session, never both. `?lucy=off` hides Lucy entirely.

## Atmosphere checks (browser)

`npm -w @gaia-skill-heaven/site run build && npm -w @gaia-skill-heaven/site run e2e` serves `dist/` with `vite preview` and drives headless Chromium: state switch (data attributes, transforms, per-layer rates), reduced motion (no conductor chunk, no drift, no running animations, state still changes), hidden document (frozen room, no rAF loop, resume without a jump), pointer budget and zero React commits, and a touch tap on an iPhone-sized viewport. Playwright is not a repo dependency: set `PLAYWRIGHT_MODULE` or have it in a normal or global install. It is not run in CI (it needs a browser download). Set `BROWSERS=chromium,webkit` and `DSF=1,2` to pick the matrix (default: both browsers, standard and high-DPI; a browser that is not installed is reported, not failed). Added cells: pointer-budget sweeps, three hidden/visible cycles, an offscreen IntersectionObserver pause, and route-away/back listener-leak checks. Headless emulation only: real devices are not covered. `node scripts/inspect-rig.mjs` lists the .riv inputs (the gaze evidence for #203).

Pointer depth is capped in `src/lucy-scene/atmosphere/pointer.ts` at 60% of a design budget for Lucy's gaze. The gaze rig does not exist yet (`LucyCharacter.look()` is a no-op), so that budget is provisional.

# DESIGN.md — the Skill Heaven site

Written from the built world, not ahead of it. The front page has a visual
system of its own; the document and the pages behind it share the older one:

| Route | Surface | Register |
|---|---|---|
| `/` | **The front page** — one fall through the seven readings | her painting, one quick cut, an operable cover; then six scenes down to the door, and the open sky behind it |
| `/landing` | **The document** | scannable; numbered sections, ledger density |
| `/instrument` | **The instrument** — the sampler | secondary; operate the line |
| `/live` | **The production update** — what shipped, the clean-install receipt, what stays provisional | ledger; one column of proof per claim |
| `/start` | **Install** — harness first, then that harness's exact path, what changes, update, remove | operate; one decision, then steps |
| `/console` | **The prototype** — every status / Lens / receipt / Ultra state, rendered by the real model from FIXTURE data | specimen sheet; dense, labelled |

The old `/hero-a` and `/hero-b` review routes are gone (`main.tsx` routes
anything unknown back to `/`), but `styles/tokens.css` is still imported at the
entry — see the collision note at the end.

## The front page (`/`) — the fall

`src/front/`. One canvas behind, type lit by it in front. The previous poster
(Hero A) is kept whole for comparison and rollback: `?cover=gold`, or one word
in `src/front/Cover.tsx`.

**The idea.** The page is one fall. A visitor drops with her through the seven
readings of the line, and every change of world is a cut she makes. It refuses
the hero with feature cards under it. There is no second accent, no card grid,
no gradient text, no rounded box: everything on the page is cut by the same
blade.

### Four worlds, one light

The world she is in owns every colour on the page. Six tokens per world, set on
`.fall[data-world]`; nothing else in the front page names a colour of its own.

```
          ground    ink       ink-2     hair (rules)            accent
zero      #050608   #e6edf1   #9db0b9   rgba(190,220,230,.18)   #37d6e0
heaven    #05060b   #eef2fb   #aab4c9   rgba(214,226,255,.20)   #7fdcff
hell      #f4f2ee   #111317   #474b55   rgba(17,19,23,.24)      #7a4408
ultra     #070503   #fff6e3   #cdbd9c   rgba(255,220,150,.24)   #ffc857
```

- **Hell is a true negative.** The stage paints everything un-inverted and turns
  the finished picture over in its last pass. Nothing is ever corrected back,
  and no CSS filter inverts a picture. Hell carries no UI red.
- **Light, not decoration.** The big word is lit from behind her and falls off
  with the distance to her. Bloom belongs to blades and to the light she stands
  in, never to type, buttons or rules.
- **Colours change on the cut.** The tokens are registered properties, so a
  block of type flips in one frame when the blow has passed it (`--flip`).

### Type

- **The word** (Anton, painted into the stage, not HTML): as wide as the window,
  behind her. `SKILL` is written across it in Kalam. On the cover it names the
  state; further down, the direction. It has to stay readable: she may cover a
  third of it, not more.
- **Headlines** Archivo `wdth 114 / wght 780`, `clamp(27px, 3.15vw, 54px)`,
  tracking −.022em, balanced. Two lines at most on the cover.
- **Text** Archivo `wdth 100 / wght 420`, 17px on 1.55. Secondary text uses
  `ink-2`, which passes 4.5:1 on every ground.
- **What a person would type or read as data** is JetBrains Mono: the command,
  the rungs, the summoned skill, doses. Nothing under 12.5px.

### The line is her katana

The seven rungs lie along the blade at the bottom edge (`EntropyLine`): sheathed
at `zero`, drawn a little further at every rung, free at `ultra`. Seven buttons
in one radio group, no in-between and no number. The mouth of the sheath stands
at the reading. It is the only control for the state, on every scene, and it
says on every surface that what a rung means is provisional.

The sword is painted like she is: hilt, guard, mouth and end cap in one tone per
world, blade and sheath stretched to the window, one glint down the steel when
the reading changes. Those pieces come with her pictures; without them the same
sword is drawn in code (`DrawnSword`). Rung names keep their distance from the
steel and from the small print under them.

### One shape

A corner is cut, never rounded. The solid action is a plate with one slanted
end (13px over its height). Quiet actions are underlined words. The install
command is a hairline box with its copy button inside. Touch targets are 44px
or more. Focus is a 2px outline in the accent, 4px away.

### The stage

WebGL2 without a scene library (`src/front/stage/`).

- **One room, one camera.** Still black water, one light, the word standing in it
  like a monument, glass around it. The camera only breathes and follows the pointer by a few pixels.
- **Glass is clear.** Hairline edges, next to no body, the ground bent a little
  behind it. Colour is an accent on one piece in five. It lights up at a blow,
  and then once in a while when light passes; it never glitters. At rest it
  stands behind her as wings of drawn panes: each feather a tone of its own, the
  edge that meets the light drawn with weight, the one below it only scratched,
  nothing behind it bent. A pane seen from its edge fades, it does not break
  into dots.
- **Her pictures** are `src/front/pack-v6/`: four paintings with what moves them,
  her eyes, the drawn wings and the sword of the line. The owner approved them for
  this page on 24 December 2026. The character canon stays v5.
- **The cut.** One blow: 120 ms of breath, one inked frame of 46 ms, a slit, and
  the old world parts along the blade's own line over 0.72 s. Hell opens
  outward, Heaven and Zero lock shut over her in 0.38 s, Ultra crosses two blades.
  The streak of the blade starts where the inked frame ends, or nobody sees it, and
  comes no more often than that frame. The type flips as
  the edge passes it. **Never two inked frames within a second**, however fast
  somebody presses.
- **At rest she lives.** The painting itself moves: a small map says which way
  each lock and each hem swings and how far along the wave it is. Skin, face,
  hands and steel hold still. She blinks with painted lids, now and then, never
  by the clock.
- **A body has to be possible.** Every picture of her passes an anatomy check in
  its private source before it reaches the page: one skeleton takes the pose,
  the build is hers, every limb has been looked at.
- **The visitor can cut.** On the cover a line drawn across her with finger or
  pointer is a blow of its own. It is an extra: every state is on the line.

### The page

1. **Loading** (`Gateway`): black, one hairline that fills with real bytes, the
   amount in words, Skip from the first frame. A warm visit never sees it. The
   copy never names the character.
2. **The first cut.** The page is there at once, on her painting of Zero. After a
   breath of 0.6 s one quick cut opens Heaven, and that is all that plays by
   itself. A rung picked before it wins, a scroll passes it, coming back never
   repeats it. Every change of state is the same quick cut from painting to
   painting.
   **The cinematic** is a film behind one button, *Play the cinematic*. Nothing
   of it is fetched before the press; without a film there is no button.
3. **The cover**: the promise and the door bottom left, one install command
   bottom right, the line along the bottom edge. On phones the same order in one
   column without the command, which waits at the door and behind *Install*: she
   keeps the upper half, and what makes a state stands clear above the headline,
   the knees and feet, Hell's blade, the sword in Zero's hands.
4. **Five scenes**, one thought each, type on one side, her on the other, and no
   two with the same frame: *summon* is the forearm, the open hand and the whole
   crystal, nothing else of her; *converge* is her eyes from edge to edge, the
   narrowest gap there is, with the type on the dark below; *explore* and *ultra* show the whole figure;
   *zero* sits still between two columns. On phones the ground rises with the
   type, so nothing is read across her face. A long text covers her, and she
   comes back behind its last line; past a short one she falls, from above it to
   below it, once. Her eyes keep to the middle of whatever room the text leaves.
   No screen is half empty, and the dark always ends with the text itself, not
   with the picture (`ground` in `stage/math.ts`).
5. **The door** is a blade of light standing ajar in the dark beside her. It opens
   a little under the pointer or the focus of what leads through it. One heading,
   the six harnesses, one command.
6. **The end** is the open sky behind that door: Heaven again, the word whole, the
   links of the page on the ground below. No footer in another style.

A text belongs to its picture: the cut that takes the picture away takes the text
with it, and the next one comes with the next picture. On a wide screen the type
under her eyes in *converge* carries its ground along as it leaves; the two
blocks of the cover have soft grounds of their own and never darken her. After
both the cut comes sooner, before the type has crossed her.

Every screen shape gets the same scenes. A text that is higher than the room
between bar and line is not pinned but scrolls past her, the page measures that
itself; the column never reaches the middle of the picture; the open hand stays
at its place in the picture whatever its shape; laptops get the same page in a
smaller type. *Artwork only* shows the whole painting, both blades and both feet,
with nothing darkened for type (`artworkFor`).

The bar has no ground of its own until type runs under it.

### Motion and its absence

- Everything that answers a press answers in the next frame.
- The stage lowers its own resolution and the number of drawings when a machine
  cannot keep up (`data-tier`). That has nothing to do with the rung `ultra`.
- Less motion asked for: the same stage draws every state once, whole, with its
  wings, ground, eyes and door, and then stands still. Nothing runs, no footage,
  and only the state in front of the visitor is fetched.
- Skip opens the page with whatever has arrived; the rest follows.
- No 3D graphics: her painting, the word and a ground for the type, in the same
  framing. None of these is a lesser page, only a quieter one.

### Do not

- write copy on her face, or let her cover a control
- add a second light, a second accent, or colour to glass at rest
- fade between worlds: a world changes on a cut or not at all
- animate layout, or anything that has no cause in the picture
- show a count, a slot, a cap or a percentage anywhere on the line
- frame two scenes alike, or let a bar suggest a comparison the figures do not
  make: doses share one track

## The older world: the document and the pages behind it

Ported from the approved Claude Design comp. Two pegs own two halves of the
palette and conflating them was the original mistake.

**The ground is washed charcoal `#1b1a1c`, never black.** A warm, desaturated
grey-brown that behaves like printed ink on uncoated stock. It is the reason the
pages read as a document rather than a screen. An earlier pass had it at pure
`#000000`; that over-correction made every accent scream.

**The ink is bone `#eeebe6`**, warm, matched to the peg's linework — not a
blue-white halo. Hairlines are that same bone at low alpha, so every rule on the
page is one family with the type.

**The prism runs at roughly half chroma.** Sampled straight off the character
the hues are display-neon: correct for a figure lit from inside on black, far
too hot as UI on charcoal. Each hue keeps its identity and loses its saturation,
so the spectrum reads as *refracted light* rather than LED.

```
ground    #1b1a1c void · #211f21 panel · #272426 card · #181718 inert
ink       #eeebe6 bone · #9a9691 dim · #67635f faint
hairline  rgba(238,235,230,.11) · strong rgba(238,235,230,.2)
prism     #a58ae0 violet  primary, interactive
          #6f96d8 blue    structure
          #5fc2d6 cyan    highlight, hover, borrowed
          #71ccae mint    measured, safe
          #e094c8 rose    the explore lane
          #d478b0 magenta edge
surface   #5fc2d6 zero · #6f96d8 heaven · #e094c8 hell · #d9b25c ultra
          (these are the calm DOCUMENT hues for /landing + /instrument;
           the animated hero motif below treats each surface as a full
           band, not a single hue)
hell      #efece7 paper · #171618 ink · rgba(23,22,24,.16) line
house     #38bdf8 research · #fbbf24 tree   (hairlines and links only)
```

### The four bands on the previous poster (N13)

The previous poster (Hero A, `?cover=gold`) reads the **one line** as four bands
and gives each its own colour language. This is louder than the document palette
above on purpose: the poster is operated, the document is read.

- **Zero — zen, washed monochrome.** No deep black; **ink grey `#3A383C` is the
  darkest tone**, on a soft paper ground `#E7E5E0`. Even the figure is rendered
  under a `grayscale(1)` wash. Calm, at rest — the floor.
- **Heaven — the full PRISMATIC spectrum.** Not a blue motif. The state word
  and accents carry the whole refracted spectrum on deep ground.
- **Hell — the INVERTED spectrum.** It is the prism inverted, and it *reads
  red* because that is what the spectrum becomes when inverted — not a red
  motif applied by hand. On the paper (inverted) page.
- **Ultra — a GOLD highlight laid over Heaven, plus a red edge.** Not flat
  gold: the final form is Heaven lit gold with a red accent (`#D9B25C` gold,
  `#C81E1E` red). The figure gets a gold drop-glow.

Two rules that are easy to break:

- **The spectrum appears as split light, never as a fill** — on every surface.
  The 56px 2px rule under a section number or a selected direction plate, the
  footer band, the section marker, and the hero's state word all carry the
  palette as split light or a plain fill. Never a gradient background, never
  gradient body text.
- **Hell is the inverted palette, and it carries no UI red.** The Hell *page*
  is the document inverted (paper + ink flip) and the Hell palette is the prism
  inverted; its only red is the figure's single tear (canon). The impact frame
  lands because the whole page flips; the character art needs no correction
  because the Hell master is *itself* a full RGB inversion — the page flips and
  the art does not.

**Faint (`#67635f`) is a hairline value, not a text value.** At 2.9:1 on
charcoal and 2.7:1 on paper it fails the 4.5:1 body floor. Both surfaces use
`dim` for the smallest labels and reserve `faint` for rules.

## Type

Self-hosted latin subsets in `src/assets/fonts/` — never a font CDN. An external
stylesheet host is a third-party runtime dependency that blocks first paint and
fails closed on restricted networks, and the fallback stack is not the design.

- **Anton** — the condensed heavy display. Two moments only: the hero's state
  word and the footer wordmark. It ships **weight 400 only**, so anything that
  inherits a bolder weight must reset it — an `h1` inheriting 700 makes the
  browser synthesise bold, which clogs the counters and stops it reading as
  Anton at all. `.hx__state` carries `font-weight: 400; font-synthesis-weight: none`.
- **Archivo (variable width)** — display and UI, pushed **wide** to match the
  peg's expanded bowls: headline `wdth 112 / wght 800`, section h2 `wdth 108`,
  labels `wdth 106`.
- **JetBrains Mono** — everything a developer would type or read as data:
  commands, doses, status chips, section numbers, nav, annotations. 9–13px,
  tracking .12–.24em.

Floor: **10px mono for HUD labels, 13px body. Nothing smaller.**

Two structural borrows: **registration marks** (a hairline cross, two 9px
circles, a rotated `PLATE NO. 001`) and **outline as a second voice** — the
footer's `SKILL HELL` as a 1.5px `-webkit-text-stroke` offset behind the solid
`SKILL HEAVEN`. It reads far better than a low-opacity fill.

## The previous poster — Hero A (`?cover=gold`)

**Kept whole for comparison and rollback** (`src/variations/VariationHeroA.tsx`):
the five-act, wheel/keyboard/touch-driven scrollytelling piece, centered and
monumental, ending on the **one line** (N13): a single ladder
`ZERO · low · med · high · xhigh · max · ULTRA` whose four surfaces are
contiguous bands. Selecting any rung frontloads the slice/glitch impact and
repaints the page to that band's motif (see the four bands above); the CTA
rewrites and glitches into existence on every switch. A persistent
`Skip · Enter the door` control routes to the document. Ultra is rendered as
the seventh, crown rung — the word reads **SKILL ULTRA**, gold with a red
edge, never "Skill Hell Ultra".

### The room — Lucy Atmosphere (#200)

The hero's band ground is no longer a flat fill: a browser-side atmosphere
(`src/lucy-scene/atmosphere/`) paints the room around the figure, driven by the
same `v.scene` that picks the figure and never by the figure itself. Lucy (today
the static v5 masters, later the Rive rig) owns everything attached to her; the
room owns light, distant glass, depth and its own transition. Contract and
evidence: `docs/lucy/atmosphere/README.md`.

- **Zero** — barely there: a bone bloom that breathes on a 12s clock, a soft
  column, a horizon hairline with a breath of Zero cyan. No shards (canon).
- **Heaven** — a prismatic **corona**: the spectrum as a ring of split light
  orbiting behind her head, never a fill. Light falls (slow shafts) while the
  distant glass rises, all planes at one shared angle: order, not symmetry.
- **Hell** — Heaven's corona printed twice in the inverted prism (rust, umber,
  olive) out of register and counter-spun; registration slips; the glass torn
  into two groups on opposing vectors with a late rust ghost. No flames, no
  smoke, no red applied by hand: its red is inverted cyan.
- **Ultra** — she lights the room: a gold bloom that flares past rest on
  arrival, a sparse crown of luminous glass fanned behind her head, fine gold
  interference rings, and one slow sweep with a red leading edge.

Rules: transform and opacity over static paint; no animated filter, backdrop
or blend mode; the atmosphere is always behind the figure; nothing in it is
interactive. The periodic Ultra "overdrive" full-screen flash is retired, so
only a band change earns an impact frame. The flank CTA plates are feathered
(`box-shadow` in the band ground at 90%) so they dissolve into the room
instead of cutting rectangles through its light.

### The poster's and the document's entrance

Before the poster, and before the document when a visit starts there, a
full-screen entrance holds the page while the live figure downloads (`src/lucy-scene/entrance/`). It is the hero's own halo: a 1.5px bone
ring whose arc closes **by bytes**, its leading edge carrying the spectrum as
four adjacent split-light stripes (never a gradient fill). Four ticks on the
ring are the four worlds (west zero, north heaven, east hell, south ultra) and
each lights in its document hue when that state becomes switchable. Inside the
ring the diamond eye outline breathes on Zero's 12s clock; the wordmark waits
under the rim in the hero's own Anton + Kalam treatment; the status line is
mono at 11px, and every number on it is a real byte count. The exit is the
impact frame (46ms, `steps(3)`, ≤8px shear, hard invert) and a cut. Nothing
fades.

Rules: the Skip plate (`SKIP · ENTER NOW → still figure`) is on screen from
the first frame and is the first tab stop; it opens the page with the v5
masters and no second figure ever shows. The copy never names the character.
On a warm cache the entrance never paints. Owner's pick from the three-concept
campaign of 2026-11-04 (`docs/evidence/loader-campaign/`, untracked).

## The instrument (`/instrument`) — the sampler

**Thesis: a surface you operate, not one you watch.** Kept as a secondary
explore page so a visitor can work the surfaces and decide which to pick. It
looks strong on desktop but lacks Hero A's animated feel, which is why it is
no longer the front door.

**The instrument renders the one line.** The rung is the only state and the
band is *read* from it, so the four direction plates are a shortcut to where a
band opens — never a second control. The ladder is always on screen, all seven
rungs, with each rung carrying its band's colour on a 2px edge; `zero` and
`ultra` are positions **on** the line, not surfaces that lack one. The impact
frame fires on a **band crossing**, not on every step: `low → med` stays inside
Heaven and repaints nothing, `med → high` cuts.

> The earlier two-dial model (a direction, plus a *per-direction* rung) is
> retired. It let the page hold a Heaven position and a Hell position at once,
> which a session cannot do, and it hid the ladder on the two bands that hold a
> single rung instead of showing where they sit.

Composition: nav → registration row (a **state index**, not an eyebrow) →
`SKILL` + the state word in Anton → command and role → blurb → the command line,
which rewrites live off the instrument → the filled CTA plus a ghost CTA → the
portable plugin install string. The approved character master for the active
state anchors the right column, bottom-aligned.

The instrument band closes the viewport: a thesis caption, four direction plates
(`/skill-zero` · `/skill-heaven` · `/skill-hell` · `/skill-ultra`), and the
`zero…max` ladder under a **skill entropy** gauge. The gauge reads out the
current rung's **direction** and its **position along the band** — never a
count. The earlier slot strip (five pips, "how many skills per gap") is
retired along with the count model itself.

**The two surfaces with no ladder render its absence as content** rather than
hiding the control — Zero states that `/summon` is the floor, Ultra states that
the controller decides. That is the clearest thing on the page about what Ultra
*is*.

**Signature interaction.** Selecting a direction fires the impact frame, and the
explore direction inverts the whole page to paper.

Layout stability is load-bearing here: the gauge column reserves one height
across all four states and the blurb reserves its tallest line count, because
otherwise clicking a direction plate relocates the plate you just clicked.

## The document — `/landing` · Lucia Refractions (draft, PR #268)

> **Draft register, pending founder review.** Design of record:
> `docs/design/landing-refractions/DESIGN-BRIEF.md` (Study A, "Prism Stage",
> founder ruling D-01). Everything in this section describes the draft; the
> previous wireframe register is the fallback if the PR does not land.

**Lucy is the heroine and the page is her instrument.** The document keeps its
job (scannable, numbered, every install path and the terminal intact), but it
is built from glass that her state cuts.

- **The stage** (`surfaces/refractions/LucyStage.tsx`). At ≥1180px a fixed
  stage on the right (40vw, 440–720px) hosts the hero's own `LucyAtmosphere`,
  the hero's band grounds and the approved v5 master for the current state.
  The document narrows so it ends over the stage's solid charcoal feather and
  never prints text on Hell's paper. Below 1180px she opens the page as a
  full-bleed plate. The stage steps aside (opacity, then hidden) when the
  closing triptych or the footer is in view, so she is never shown twice.
- **Lucy is alive on the desktop stage** (founder ruling D-07: "Rive supersedes
  masters, create both and ill decide the interaction"). The hero's own
  `LucyRiveFigure` runs inside the stage's figure box with the hero's per-state
  treatment; while she is live no master shows. The masters remain the phone
  plate, the reduced-motion path, the fallback when Rive cannot run, and
  `?lucy=static`. A cut animates the figure in place (Web Animations), so the
  rig is never remounted and owns its own transition; the scene root wraps the
  figure, so she pauses whenever the stage steps aside.
- **One Lucy per visit** (founder, 2026-11-18: "Lucy Rive default, but if user
  skipped rive assets loading page (should show up once someone goes to the
  site) then static. Similar behavior to the home page. Nothing shoud be loaded
  twice."). The entrance shows once per page load, on whichever page the
  visitor reaches first (`/` or `/landing`, desktop). Its outcome holds for the
  visit (`src/lucy-scene/session.ts`): live means later pages go live without
  it; Skip means the masters everywhere. The figure's bytes are fetched once
  and shared between pages (`src/lucy-scene/rive/sharedFetch.ts`); a Skip stops
  any download still in flight; while she is live no master is fetched.
- **One state, many hands.** `data-lucy` on the root is cast by the hero
  handoff (`?tab=`, or `?section=doors` → Zero), a sampler tab (click only,
  never the auto-run), a rung, a direction card, and her own switch. The
  last explicit choice wins. Casting from elsewhere moves the ladder to where
  that band opens (`zero · low · high · ultra`), so the page never holds two
  positions at once. The terminal's logic is untouched; the cast happens beside it.
- **The shard grammar** (`surfaces/refractions/refractions.css`). Panels paint
  their glass on two pseudo layers (edge, then face) instead of clipping the
  host, because a clip would also clip the tooltips inside them. Her state
  re-cuts every pane on the same frame: **Zero** plain (4px bevel, hairline, no
  prism), **Heaven** ordered (struck corner, one shared rake), **Hell**
  fractured (a notch in the right edge, the prism inverted), **Ultra** crowned
  (the top edge peaks at 62%, gold with a red leading line). Tabs, rungs,
  chips and the solid action are blades with one kissaki cut.
- **Tear geometry.** In Hell and Ultra the §04 state cards and the dose readout
  end in a tapering drip, drawn in the state's ink. The tear itself is never
  multiplied or recoloured. The `?tear=1` leader (one red hairline from her
  real tear) is a founder-gated preview, off by default (D-03).
- **Light.** Split light stays on bevels and rules, never a fill. The page
  carries one faint sheen every 12s in Heaven and Ultra; a cut fires the impact
  frame on the stage only, plus one streak at ribbon height. No flare or glow is
  ever attached to her eyes (owner ruling, gaia-research/lucy).
- **Her reflection** sits in the terminal case's top-right glass: the same
  master, never mirrored, never inverted by CSS.
- **§05 is the three-name signature**: one beam enters a prism and leaves as
  *Gaia Skill Tree — the record*, *Gaia Research — the laboratory*,
  *Gaia Skill Heaven — the runtime*.
- **Anton** gains no new moment: the stage's outline word is the hero's own
  state word, continued as the seam, and it fades once the arrival scrolls away.

| § | Name |
|---|---|
| — | Arrival — the seam: her stage beside the headline; compact LIVE chip; dose readout as a glass instrument |
| 01 | Install in your harness — portable plugin first, Claude compatibility flow, standalone launcher secondary |
| 02 | Demo — "Watch it run."; the third install copy as a one-line disclosure (D-04, ruled); the terminal in a glass case |
| 03 | Skills live in your session — unchanged behaviour and copy; glass only |
| 04 | Heaven or Hell? — the peak: a rung re-casts her and re-cuts the page; Ultra says "provisioned · supervised run to come" |
| 05 | Three names, one Gaia |
| — | Closing triptych (tall shards), then the footer, byte-identical |

**§03 is still the strongest section and must not be weakened.** The argument
lands because the reader causes the mutation and then watches `git status`
refuse to notice. The redesign only changes its glass.

## The impact frame

One shared mechanic, same numbers on both surfaces:

- `46ms`, `steps(3, end)`, shear plus translate, **max 8px** displacement.
- Hard invert on the same frame: `#1b1a1c → #efece7`, `#eeebe6 → #171618`.
- **The front page and the previous poster own the full-page invert.** On the landing page it is scoped to
  the terminal panel, because the reader is mid-document.
- Nothing eases. Transitions are linear so the flip reads as a **cut, not a
  fade**.

## Art

Approved v4 character masters at `src/assets/lucy/v4-approved/set-a/`, the
alpha-verified katana pack at `src/assets/lucy/frontpage/katana-authority-v2/`,
and state icons under `identity/`.

Canon that is not negotiable:

- **Zero carries no wings.** Never composite a wing or shard asset behind it.
- **Hell is a full RGB inversion of Heaven** — never colour-corrected back,
  never inverted a second time by a CSS filter.
- Sets A, B and C are all owner-approved; do not collapse them to one. The
  hero and landing default to set A.
- The katana pack is the one alpha-certified family. The character masters carry
  uncertified mattes, so prefer them composited on a dark ground over hard
  cutout use.
- **The logo stays a dashed slot.** It is the one asset still in commission.

## Product-truth guardrails

- Doses are always **two numbers**, never averaged; floors named separately.
- The launcher **composes and execs** — it never stashes, restores, or mutates.
- **The bottom rung is `zero`, never `off`.** `off` named a switch position;
  `zero` names a reading of the quantity the line measures.
- **`slots`, `RUNG_SLOTS`, "budget", "cap", "how many skills", "per-gap budget"
  are banned vocabulary**, along with `slider`. The control is a ladder with
  discrete rungs, and a rung names a **direction** and a **position along its
  band** — never a number. What a rung means in behaviour, and where each band
  opens (`low`, `high`), is provisional: every surface that renders the line says
  so. That is a **research** status, not a product status — see the next rule.
- **Hell and Ultra are not gated, locked, sealed, or refused.** Nothing on the
  line refuses. Do not write copy that denies a sealing that was never on the
  table — the denial implies the thing.
- **Skill Zero subtracts; Skill Heaven converges.** Never attribute stripping,
  evicting, or subtracting to Heaven.
- **Install hierarchy is visible and honest.** Show the portable
  `install-agent-plugin.sh` package first, then explain that each Agent Plugins
  client owns registration, enablement, updates, and cache behavior. Keep
  Claude's two-line marketplace flow as tested compatibility, show
  `install.sh` as the secondary standalone launcher route, and do not make the
  five pinned harness examples a support boundary. There is no `npx` path and
  no `skill-heaven.dev`.
- No fabricated logos, pricing, testimonials, or counts. `19,661` · `20,176` ·
  `28,379` · `−28.9%` · `+515 tok` are the real measured figures. The entropy
  curve and the Heaven/Hell stamps are **not built** — never rendered as
  results.
- **Two statuses, never conflated.** Skill Heaven the *tool* is **LIVE** (a mint
  `LIVE` chip in the chrome and footer, linking to `/live`). The *research* is
  **PROVISIONAL** where the evidence says so (an amber `PROVISIONAL` chip on rung
  meaning, band openings and anything gated on behavioural evidence). Do not
  delete a PROVISIONAL marker because the tool shipped, and do not put a WIP
  marker on something because the research is open. The ladder cards are LIVE;
  the ladder's *meaning* is PROVISIONAL.
- **The standing-dose bars are historical** and say so beside the numbers: they were
  measured before the bundled summon MCP was admitted to the product floor, which
  the shipped floor now includes and the figures do not price.
- **The terminal on `/landing` is an illustration**, labelled as one. It must not
  show a summon performing something the product does not do (no "autonomous",
  no standing "auto-summon", no pull request the tool opens).

## The instrument — one palette across site, desktop and terminal

The status line, the Lens band, receipts and the console are projections of
one model (`packages/status`, design of record `docs/CONTROL-PLANE.md`). Their
colours come from one table, `ROLE_COLORS` in `packages/status/src/tokens.ts`,
painted on the web as `--shi-*` custom properties by
`src/instrument/StatusLine.tsx`. The instrument uses the **document** hues:
zero `#5fc2d6`, heaven `#6f96d8`, hell `#e094c8` (never red), ultra `#d9b25c`,
Arbor `#55c878` (canonical Arbor evidence only — nothing draws it today),
failure `#c81e1e` (one-glyph `!` only; it fails 4.5:1 as text), amber
`#e0b45c` for FIXTURE / PREVIEW / PROVISIONAL.

**Known drift, recorded rather than repainted:** `system.css` defines
`--sh-zero: #8b8890` and `--sh-hell: #c89a3f`, which disagree with the document
hues listed under "The world" above (`#5fc2d6`, `#e094c8`). The instrument does
not read `--sh-*` for that reason. Reconciling the site tokens is a separate
pass; do not "fix" it by pointing the instrument at `--sh-*`.

Rules the instrument keeps everywhere: colour never carries meaning alone
(`‹‹ ››` direction, `◇/◆` umbrella/Ultra, `×` refusal, `?` unknown, `!` error);
the reading is the last thing a narrow layout drops; fixture data always wears
its FIXTURE chip; a selected rung is shown as selected, never as enforced.

## Token collision — read before adding a surface

`styles/tokens.css` (the retired prototype routes' palette, still imported by
`main.tsx`) and `styles/system.css`
both define seven `--sh-*` names with **different meanings**, most dangerously
`--sh-ink`: bone body text here, a near-black card fill there. Import order
decided the winner at `:root`, which made both production surfaces draw
`#10121d` on `#1b1a1c` — invisible.

`system.css` re-declares the contested names on the `.hx` and `.lp` roots, so
specificity settles it instead of import order. **A new production surface must
add its root to that block**, or retire `tokens.css` — now that the prototype
routes are gone, retiring it is the cleaner fix and is still outstanding.

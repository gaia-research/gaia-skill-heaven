# DESIGN.md — the Skill Heaven site

Written from the built world, not ahead of it. The front page has a visual
system of its own. The pages behind it are one family: each opens on her stage,
shot from another side, and goes on in a document cut from the same glass.

| Route | Question it answers | Register |
|---|---|---|
| `/` | What is this? | **the front page**: one fall through the seven readings; her painting, one quick cut, an operable cover, then six scenes down to the door |
| `/how` | How does it work? | SUMMON: a crystal over her open hand, then one recorded summon as a beam of light, the doubts, four panes |
| `/modes` | Narrow it down, or go wide? | ZERO, CONVERGE, EXPLORE, ULTRA: the whole page stands in the world of the mode; four panes to choose from, the line, what really happened |
| `/start` | How do I install it? | a door that stands open a crack: your agent, its steps, and the first command in one view |
| `/commands` | What do I type? | a slash as tall as the window, her blade across it, and the commands on the glass of their modes |
| `/tested` | How do you know? | TESTED: a crystal held up to the light; lit glass for what was checked, empty frames for what nobody has shown |
| `/console` | Do I want the console? | her eyes: she looks back; the answer first, one labelled example |
| `/gaia` | Who is she, and what else is there? | LUCY: a portrait, the same face in four states, two closed doors, one light with three names |
| `/console/states` | (for reviewers) | specimen sheet: every console state, from fixtures, labelled |

`/landing`, `/live` and `/instrument` were pages once. They lead to the page that
answers the same question now (`src/site/forward.ts`); the front page still opens
the first of them by name. An unknown address gets a page of its own that says so
and lists what there is.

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
zero      #1b1a1c   #eeebe6   #b4b1ad   rgba(238,235,230,.18)   #8b8890
heaven    #05060b   #eef2fb   #aab4c9   rgba(214,226,255,.20)   #7fdcff
hell      #f4f2ee   #111317   #474b55   rgba(17,19,23,.24)      #7a4408
ultra     #070503   #fff6e3   #cdbd9c   rgba(255,220,150,.24)   #ffc857
```

- **Zero is washed.** Black and white on charcoal, and nothing else in colour: her
  picture goes through `grayscale(1) brightness(1.55) contrast(1.06)` (in the
  stage's figure shader, and as CSS where there is no 3D), the light round her is
  grey, her sword on the line is grey, and her bright hair throws a soft white
  halo. No glass, no coloured light, no shadow cast under her. The pages behind
  the front page do the same: Zero's tokens in `site/site.css`, its sword there, and
  its pictures in `assets/shots`, which the washed stage takes.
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
  her eyes, the drawn wings and the sword of the line. The owner approved the first set for
  this page on 24 December 2026. Zero, Heaven and Ultra are the v7 paintings chosen on
  28 December (#456); Hell is still the first set, file for file. The character canon stays v5.
- **The cut.** One blow: 120 ms of breath, one inked frame of 46 ms, a slit, and
  the old world parts along the blade's own line over 0.72 s. Hell opens
  outward, Heaven and Zero lock shut over her in 0.38 s, Ultra crosses two blades.
  The streak of the blade starts where the inked frame ends, or nobody sees it, and
  comes no more often than that frame. The type flips as
  the edge passes it. **Never two inked frames within a second**, however fast
  somebody presses.
- **Ultra arrives.** She is the only state with an entrance of her own (`stage/crown.ts`, a
  function of the seconds since the blow, so it can be interrupted at any frame). She stands
  close to the lens with both blades crossed, and the old world opens along those very lines,
  from the point where the steel crosses. She flings them apart, the light runs down the steel
  from guard to point, the smoke leaves it, the camera falls back, and the glass unfolds behind
  her, coverts first. The page is hers to use the whole time: it takes no longer than any other
  cut. Her arms are cut out of the painting by one small mask and turned about shoulder, elbow
  and wrist. Bones never stretch, and with no turn it is the painting, pixel for pixel.
- **Smoke, glass, hair and steel are four things.** The smoke (`stage/aura.ts`) is the three
  approved paintings of it, and it runs through them: Golden Tempest as she arrives, then
  between Ember Veil and Solar Bloom, and up again when light passes through the glass. It
  comes off the steel, follows the sword a moment late, has no outline and no strand, and
  never rises above her hips: that air belongs to the wings. Her own light is a low one along
  her outline, and lowest round her head.
- **The star in her eye** is lit by the stage: the canon gives Ultra's open eye a diamond.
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

## The pages behind the front page

`src/site/` is what they share, `src/pages/` and `src/surfaces/{Start,Console}.tsx`
are the pages. Everything is scoped under `.sx`, and no class shares its name with one
of the front page's (a test says so): that stylesheet stays loaded.

**The idea.** She never leaves. That is *Prism Stage*, the direction the founder chose on
2026-11-18 (`docs/design/landing-refractions/DESIGN-BRIEF.md`). Every page opens on her
stage in a shot of its own, her blade cuts the picture into the document, and the document
is made of the same glass. The first version of these pages was a plain bench
under the poster; the founder sent it back on 2026-12-26: "design wise, which is the main
thing, we lost a lot".

What the words do has not changed. A page answers one question, says the answer in its
first line, and lets a reader open more. Nothing a reader needs is behind a closed row, and
nothing behind one is news: a closed row already shows its short answer.

### The stage

`Scene` (`site/Scene.tsx`): a picture from edge to edge under a bar without a ground of its
own, what the page says first on top of it, and a slanted **cut** into the document with a
line of split light along it. The cut always rises to the right, like the slash.

- The pictures are **shot, not drawn**. `site/shots.ts` says where the camera stands, which
  state she is in and which word is behind her; `node scripts/shoot.mjs` loads the front page's
  own stage, lets it come to rest and keeps what is on the canvas. Two shapes, wide and tall.
  To change a picture, change its line and shoot again. Never edit a file in `assets/shots`.
- The word behind her is the page's verb or name, in Anton, whole and never cropped. Zero's
  door, the slash and her eyes need none.
- The side that carries type keeps its ground. Her face is never covered: the panes on
  `/modes` stop before it at every width.
- **Loose glass** hangs on the cut, nearer than she is, and drifts a little as the page
  moves. Heaven's shards are the approved ones. Hell borrows them, turned over. Ultra has its
  own. **Zero has none**, and no prism either.
- On a phone she comes first, and her ground rises under the type. Where a visitor came for a
  task (Install, Commands) the picture is short.

### The light means something

A session is a beam of light, and a skill is the crystal it passes through (`site/Light.tsx`).
Split light is never decoration on its own:

| Where | What the light does |
|---|---|
| `/how`, beside the recorded summon | white, until the skill arrives; six colours while it is there; white again after |
| Zero | one line, left alone |
| Heaven | six rays close in. Beside the recorded talk they don't quite meet, because the talk doesn't end |
| Hell | one ray goes in, six come out |
| Ultra | both. The plan's three parts share one beam, turned by the step each part names |
| `/gaia`, the work | one beam, a prism, three names |

The six hues run at half chroma in the document and brighter on her stage, as hard stripes:
along an edge, a rule or a ray. Never a gradient behind type, and never the colour of type.

### The glass

Three cuts of one material, all in `site/site.css`:

- a **pane** (`.pane`): struck at its top left corner, where the light goes in, and no top edge
  is level. `data-unlit` keeps the light out: what was not checked, what is not in hand.
- a **slab** (`.sx-more`, `.slat`): one row of a stack, slanted at its right end. The one in hand
  takes the light.
- a **plate** (`.sx-plate`): the one filled action, slanted at 13px, as on the front page.

The world a page or a pane is in cuts its glass: plain in Zero, ordered in Heaven, broken in
Hell (a notch in the right edge), crowned in Ultra. Frames without glass in them mean that
nobody has shown it (`/tested`). Nothing is rounded.

### The ground and the four worlds

Six colours make a world, the same six as on the front page: `--ground --ink --ink-2
--hair --veil --accent`. A test keeps the four worlds equal in `site/site.css`
and `front/front.css`. The document
stands on washed charcoal `#1b1a1c` with bone ink `#eeebe6`, never on black, so it reads
as print against her stage. On `/modes` the whole page, bar and foot included, stands in
the world of the mode.

`--ok` (mint) says checked and `--open` (amber) says not proven or not real, always beside
their word. `--pit` is the ground of what a program printed, where that is not a pane.

### Type

Archivo, wide for headings (`wdth 114 / wght 780` for a page's one `h1`, `111 / 740`
for `h2`), plain for text at 17px. A heading of two sentences breaks between them. A section's
heading has the light coming in from the edge of the window up to its first letter. Mono
is for what somebody types or a program printed, and for nothing else: no mono labels,
no small capitals, no section numbers, no word above a heading. Anton is on her stage and in
the foot.

### What repeats

- **The frame** (`Shell`): the bar in the front page's own measures, four pages and one
  filled action. On a phone the menu is a table of contents with a line about each page,
  Lucy's and the console's too, not a row of words.
- **The foot** (`Foot`): every page once, a band of split light, and the name of the house set
  over the outline of the other one. On `/modes` the mode in hand stands on top. The brief of
  November already called the foot non-negotiable, and when these pages first came without one
  the founder asked for it back: "I also need a stylized footer like before".
- **A row** (`More`): question, short answer, a chevron. One open at a time per page.
  Never a row inside a row. The chevron has no stem: the front page's stemmed arrow means
  "fall".
- **A command** (`Cmd`): what to type, and a button that takes it. The short name, always:
  `/summon`, `$summon` (`site/spell.ts`). On the agents that know a pasted command only by its
  full name, the button hands that over. What is the visitor's own to fill in is shown dimmer
  and is not copied. If copying is not allowed, the text is selected and the page says why.
- **A choice of two** (`Switch`), and **the choice of agent** (`HarnessPick`,
  `Spelled`). Chosen once, it holds for the visit, in the address and in memory.
  Nothing about it is stored.
- **The visitor's own system** (`useSystem`): folders, variables and commands are spelled
  the way the machine in hand spells them. The first guess can be changed where it matters.
- **A place** (`?at=remove`): an address inside a page. It opens the row and shows it.
- **Coming back** (`arrival.ts`): Back, Forward and a reload return to the spot, with the
  answers open that were open. The site keeps this itself, in the tab, under a mark of each
  history entry. A link and a typed address open at the top. The front page is asked
  nothing: it opens where it wants to.
- The **diamond** marks where you are: in the bar and on the line.

### Motion

She cuts the page once as it opens. A change of mode is a cut too: the new picture opens along
the blade in 420ms, with the old one still underneath. The light beside the summon goes down as
fast as the reader does, where the browser can tie the two. With less motion asked for,
everything is simply there.

### Limits

- A page as opened: about three screens on a desktop, six on a phone, one thing to
  decide first. How it works is the longest of them, and Install the shortest.
- One fact has one page. Others link to it.
- Demonstrations come from `src/data/runs.json`, recorded from the shipped engine by
  `scripts/capture-runs.mjs`. Heaven and Hell are shown answering one and the same sentence, in
  two live sessions quoted word for word (`src/pages/live.ts`): the first recording of each, not
  the best one. The page says what was recorded and what was written.
- Fixture data appears on `/console` and `/console/states` only, labelled where it
  stands.
- No page types a version (PRODUCT.md, Versions). The exact version behind "a live test"
  is a tooltip on dotted words: hover, focus or tap shows it, Escape puts it away, and the
  sentence is complete without it (`Exact`, `src/site/parts.tsx`).

### Do not

- let a style reach outside `.sx`, or name a class the front page has: a sheet that a page
  brought along is still loaded when the visitor returns there, and the other way round
- mirror, recolour or redraw her, or generate a picture for a page: aim the camera instead
- print the full name of a command (`/skill-heaven:summon`). It is said once, on `/commands`,
  where a command isn't found
- type a command into a page: it comes from the compat table
- light a pane that has nothing to say, or run a coloured stripe down the side of a box
- show which version of an agent was tested, or type any version at all
- frame the modes as "who picks the skill" (PRODUCT.md, The frame)
- add a page for something that is a row, or a row for something that is a sentence
- link the manga or the wiki, or write their addresses down, before their release is
  authorised (`VITE_GAIA_MANGA_URL`, `VITE_GAIA_WIKI_URL` open them in a build)

## The previous poster's palette

Ported from the approved Claude Design comp, and still what `styles/system.css`
declares at `:root`. The previous poster and the console's state sheet are drawn
with it. Two pegs own two halves of the palette and conflating them was the original
mistake.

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
          (the calm hues of the state sheet; the poster below treats each
           surface as a full band, not a single hue)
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

- **The spectrum appears as split light, never as a fill.** Never a gradient
  background, never gradient body text.
- **Hell is the inverted palette, and it carries no UI red.** The poster's Hell is
  the page inverted (paper + ink flip) and the Hell palette is the prism
  inverted; its only red is the figure's single tear (canon). The impact frame
  lands because the whole page flips; the character art needs no correction
  because the Hell master is *itself* a full RGB inversion — the page flips and
  the art does not.

**Faint (`#67635f`) is a hairline value, not a text value.** At 2.9:1 on
charcoal and 2.7:1 on paper it fails the 4.5:1 body floor. Both surfaces use
`dim` for the smallest labels and reserve `faint` for rules.

## Type files

Self-hosted latin subsets in `src/assets/fonts/` — never a font CDN. An external
stylesheet host is a third-party runtime dependency that blocks first paint and
fails closed on restricted networks, and the fallback stack is not the design.

- **Anton**, the condensed heavy display. It ships **weight 400 only**, so anything
  that inherits a bolder weight must reset it: an `h1` inheriting 700 makes the
  browser synthesise bold, which clogs the counters.
- **Archivo (variable width)**, display and text.
- **JetBrains Mono**, what a developer types or a program printed.

## The previous poster — Hero A (`?cover=gold`)

**Kept whole for comparison and rollback** (`src/variations/VariationHeroA.tsx`):
the five-act, wheel/keyboard/touch-driven scrollytelling piece, centered and
monumental, ending on the **one line** (N13): a single ladder
`ZERO · low · med · high · xhigh · max · ULTRA` whose four surfaces are
contiguous bands. Selecting any rung frontloads the slice/glitch impact and
repaints the page to that band's motif (see the four bands above); the CTA
rewrites and glitches into existence on every switch. A persistent
`Skip · Enter the door` control leads to `/landing`, and so to How it works. Ultra is rendered as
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

### The poster's entrance

Before the poster, a full-screen entrance holds the page while the live figure downloads (`src/lucy-scene/entrance/`). It is the hero's own halo: a 1.5px bone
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
On a warm cache the entrance never paints. Owner's pick of 2026-11-04 from three
concepts, whose files were never committed.

## The impact frame

The previous poster's cut:

- `46ms`, `steps(3, end)`, shear plus translate, **max 8px** displacement.
- Hard invert on the same frame: `#1b1a1c → #efece7`, `#eeebe6 → #171618`.
- **The front page and the previous poster own the full-page invert.** Behind them a
  change of world stays inside its window.
- Nothing eases. Transitions are linear so the flip reads as a **cut, not a
  fade**.

## Art

Approved v4 character masters at `src/assets/lucy/v4-approved/set-a/`, the
alpha-verified katana pack at `src/assets/lucy/frontpage/katana-authority-v2/`,
and state icons under `identity/`.

Canon that is not negotiable:

- **Zero carries no wings.** Never composite a wing or shard asset behind it.
- **Hell is a full RGB inversion of Heaven**, never colour-corrected back. The v4 and
  v5 masters are delivered inverted and take no CSS filter; the v6 painting is delivered
  as the negative of what is shown and takes exactly one (`invert(1)`).
- Sets A, B and C are all owner-approved; do not collapse them to one. The
  previous poster defaults to set A.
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
- **The install page is about the visitor's own agent.** It asks which one, preselects
  none, and prints that agent's steps from the compat table: two published lines typed
  inside Claude Code, one command for the others that stages the package and registers
  it, with the same steps by hand in a row below. The launchers are a separate, optional
  install. The six named agents are what was checked, not a support boundary. There is no
  `npx` path and no `skill-heaven.dev`.
- No fabricated logos, pricing, testimonials, or counts. `19,661` and `20,176` tokens
  (and `+515` between them) have ledger records. `28,379`, and the `−28.9%` that rests on
  it, have **none** (gaia-research claim index, C3): the front page shows them as
  historical until #451 takes them off, and one closed row on `/tested` says what they rest on.
  No other page prints them. The entropy curve and
  the Heaven/Hell stamps are **not built** — never rendered as results.
- **Two statuses, never conflated.** Skill Heaven the *tool* is **LIVE**: it
  installs, and `/tested` says what was checked. The *research* is **PROVISIONAL** where
  the evidence says so: the word stands beside the line on `/modes`, with a link to what
  is open. Do not delete it because the tool shipped, and do not call something
  unfinished because the research is open.
- **The standing-dose bars are historical** and say so beside the numbers: they were
  measured before the bundled summon MCP was admitted to the product floor, which
  the shipped floor now includes and the figures do not price.
- **Nothing on the site plays a scripted session.** What a summon looks like is a
  recording of the shipped engine, and the page says which part of a recording a person
  wrote. No page shows a summon doing something the product does not do.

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
hues listed under "The previous poster's palette" above (`#5fc2d6`, `#e094c8`). The instrument does
not read `--sh-*` for that reason. Reconciling the site tokens is a separate
pass; do not "fix" it by pointing the instrument at `--sh-*`.

Rules the instrument keeps everywhere: colour never carries meaning alone
(`‹‹ ››` direction, `◇/◆` umbrella/Ultra, `×` refusal, `?` unknown, `!` error);
the reading is the last thing a narrow layout drops; fixture data always wears
its FIXTURE chip; a selected rung is shown as selected, never as enforced.

/**
 * Product truth for every surface on this site.
 *
 * One mechanic — `summon` — and ONE LINE: a single ladder
 * `zero · low · med · high · xhigh · max · ultra` whose four surfaces are
 * contiguous bands read from the current rung (zero = Zero, low·med = Heaven,
 * high·xhigh·max = Hell, ultra = Ultra, the crown rung).
 *
 * What the line measures is SKILL ENTROPY — how much skill variety and volume
 * enters a session. A rung is a reading of that quantity, so it names a
 * direction and a position along its band; it never names a count. No rung
 * carries a number and no summon is capped.
 *
 * TWO STATUSES, NEVER CONFLATED. Skill Heaven the TOOL is LIVE: it installs from
 * main, a fresh install was verified end to end (see `release.ts`), and the
 * surfaces below are real. What stays PROVISIONAL is the research claim about
 * rungs — what each rung means in behaviour, and where each band opens — plus
 * everything gated on behavioural evidence that does not exist yet (SPEC INV-10
 * stands, unmet; composition is relevance-only; Arbor evidence is reported, not
 * applied). Do not delete a PROVISIONAL marker because the tool shipped, and do
 * not add a WIP marker to something because the research is open.
 *
 * Every figure here is either a real measured benchmark result or explicitly
 * flagged provisional. Nothing is invented: no testimonials, no logos, no user
 * counts, no pricing. No command appears here that the tool would reject.
 *
 * Authority: docs/LADDER-FLOW.md (N13) · docs/AGENT-PLUGIN.md (install) ·
 * gaia-research/founder/RATIFICATION.md · packages/site/PRODUCT.md
 */

export const SITE = {
  name: 'Skill Heaven',
  repoName: 'Gaia Skill Heaven',
  /** The tool's production status. NOT a claim about the research (see above). */
  status: 'LIVE',
  /** Chrome/footer label. The plugin version is read from `release.ts`. */
  version: 'LIVE',
  tagline: 'Stop installing skills. Start summoning them.',
  repoUrl: 'https://github.com/gaia-research/gaia-skill-heaven',
  issuesUrl: 'https://github.com/gaia-research/gaia-skill-heaven/issues',
  /** The only machine-readable declaration is the plugin manifest (MIT); the repository carries no LICENSE file. */
  licence: 'MIT',
} as const;

/* -------------------------------------------------------------------------
   The mechanic
   ------------------------------------------------------------------------- */

export const MECHANIC = {
  verb: 'summon',
  line: 'A skill enters context on demand, for one session. Nothing is installed.',
  floor: '/summon',
  floorNote:
    'The single summon. Present in every implementation, at every rung, on every door.',
} as const;

/* -------------------------------------------------------------------------
   The four surfaces
   ------------------------------------------------------------------------- */

export type SurfaceId = 'zero' | 'heaven' | 'hell' | 'ultra';

export interface Surface {
  id: SurfaceId;
  name: string;
  command: string;
  role: string;
  /** one line, reader-facing */
  blurb: string;
  /** what the ladder means here, or null when the surface has no ladder */
  ladder: 'converge' | 'explore' | null;
  defaultRung: RungId | null;
  hue: string;
  /**
   * The per-skill HH Index stamp this band is DESIGNED to read, for the two
   * bands that would read one. `heaven-native` and `hell-safe` are the two
   * halves of the same question — does a skill hold up when few are in context,
   * and does it stay safe when many are. The research lives at `HOUSES[0].href`.
   *
   * They are not shipped routing. Stamps are not built, so eligibility today
   * falls back to relevance ranking, and no surface may render stamp-gated
   * routing as running. Every surface that shows a stamp must therefore also
   * say what routing does today; `STAMP_ROUTING_NOTE` is that sentence.
   */
  stamp: { label: string; note: string } | null;
}

/**
 * The one sentence that keeps a stamp honest. Print it wherever the stamps are
 * named — they describe an index being measured, not a router that is running.
 */
export const STAMP_ROUTING_NOTE =
  'The stamps are not built. Until they exist, routing ranks on relevance alone — nothing here is stamp-gated.';

export const SURFACES: Surface[] = [
  {
    id: 'zero',
    name: 'Skill Zero',
    command: '/skill-zero',
    role: 'the launcher',
    blurb:
      'Severs the catalogue to its nearest achievable zero and restores only what you name. Ships with /summon by default.',
    ladder: null,
    defaultRung: null,
    hue: 'var(--sh-zero)',
    stamp: null,
  },
  {
    id: 'heaven',
    name: 'Skill Heaven',
    command: '/skill-heaven',
    role: 'converge',
    blurb:
      'Converge: summon narrowly, one gap at a time. Fewer skills, chosen tightly against the gap in front of you. The agent may suggest skills; you choose whether to summon one.',
    ladder: 'converge',
    defaultRung: 'low',
    hue: 'var(--sh-heaven)',
    stamp: {
      label: 'heaven-native',
      note: 'skills that still carry a gap when few are in context',
    },
  },
  {
    id: 'hell',
    name: 'Skill Hell',
    command: '/skill-hell',
    role: 'explore',
    blurb:
      'Explore: summon widely around the gap. More experts in context — better, until it is not. Type /skill-hell and the agent may find, safety-check and summon skills itself; skill content stays untrusted.',
    ladder: 'explore',
    defaultRung: 'high',
    hue: 'var(--sh-hell)',
    stamp: {
      label: 'hell-safe',
      note: 'skills that stay safe when many are',
    },
  },
  {
    id: 'ultra',
    name: 'Skill Ultra',
    command: '/skill-ultra',
    role: 'the controller',
    blurb:
      'Picks the direction and the position gap by gap, under your request and permissions. No ladder of its own — nothing to set.',
    ladder: null,
    defaultRung: null,
    hue: 'var(--sh-ultra)',
    stamp: null,
  },
];

export const surfaceById = (id: SurfaceId): Surface =>
  SURFACES.find((s) => s.id === id)!;

/* -------------------------------------------------------------------------
   The ladder — discrete rungs, never a continuous fader.

   What it measures is SKILL ENTROPY: how much skill variety and volume enters
   a session. A rung names a DIRECTION along that scale and a POSITION along
   its band. It never names a count — no rung carries a number and no summon
   is capped. How far a rung reaches on a given gap is the agent's call,
   worked out in use while the benchmark is built.

   ⚠ PROVISIONAL (the research, not the tool). What a rung means in behaviour,
   and where each band opens — Heaven at `low`, Hell at `high` — are working
   defaults, not findings. Every surface that renders the line says so.
   ------------------------------------------------------------------------- */

export type RungId = 'zero' | 'low' | 'med' | 'high' | 'xhigh' | 'max' | 'ultra';

/** Which way along skill entropy a rung moves the session. Never a quantity. */
export type Direction = 'floor' | 'converge' | 'explore' | 'crown';

export interface Rung {
  id: RungId;
  /** the direction this rung reads as — never a count */
  direction: Direction;
  /** where it sits along its band, reader-facing */
  position: string;
  /** what the rung means, one line */
  note: string;
  /** the band opens here — Heaven's `low`, Hell's `high`. PROVISIONAL. */
  opens?: boolean;
  /** the crown rung: it picks the reading instead of being one */
  crown?: boolean;
}

export const RUNGS: Rung[] = [
  {
    id: 'zero',
    direction: 'floor',
    position: 'the floor of the line',
    note: 'Zero skills, zero skill entropy. Nothing automatic — /summon still works by hand.',
  },
  {
    id: 'low',
    direction: 'converge',
    position: 'the band opens here',
    opens: true,
    note: 'Narrow onto the gap in front of you. The tightest useful reach.',
  },
  {
    id: 'med',
    direction: 'converge',
    position: 'further along the band',
    note: 'Still converging, with more room to move — a second reading of the same gap.',
  },
  {
    id: 'high',
    direction: 'explore',
    position: 'the band opens here',
    opens: true,
    note: 'Widen around the gap. More experts in context — better, until it is not.',
  },
  {
    id: 'xhigh',
    direction: 'explore',
    position: 'further along the band',
    note: 'Reaching wider. A broader search, and a heavier session to pay for it.',
  },
  {
    id: 'max',
    direction: 'explore',
    position: 'the far end of the band',
    note: 'The widest the line reaches. Where the curve is expected to turn.',
  },
  {
    id: 'ultra',
    direction: 'crown',
    position: 'the crown of the line',
    crown: true,
    note: 'Picks the direction and the position for you, gap by gap. Nothing to set.',
  },
];

/** The word a surface shows for a rung's direction. */
export const DIRECTION_WORD: Record<Direction, string> = {
  floor: 'the floor',
  converge: 'converge',
  explore: 'explore',
  crown: 'auto',
};

/** One line, four bands: which surface a given rung belongs to (N13). */
export const RUNG_BAND: Record<RungId, SurfaceId> = {
  zero: 'zero',
  low: 'heaven',
  med: 'heaven',
  high: 'hell',
  xhigh: 'hell',
  max: 'hell',
  ultra: 'ultra',
};

/**
 * The inverse of `RUNG_BAND`: where each band opens on the line. Naming a
 * surface is naming a rung, because a session sits at exactly one rung and the
 * surface is READ from it — there is no separate surface to select.
 *
 * Heaven's `low` and Hell's `high` are PROVISIONAL working defaults, not
 * findings. `zero` and `ultra` are single-rung bands, so theirs are exact.
 */
export const BAND_OPENS: Record<SurfaceId, RungId> = {
  zero: 'zero',
  heaven: 'low',
  hell: 'high',
  ultra: 'ultra',
};

/** What the line measures. Surfaces that already say "skill entropy" use this
 *  as the definition rather than repeating the term. */
export const LADDER_MEASURE =
  'How much skill variety and volume enters a session.';

export const LADDER_WIP =
  'No rung carries a count and no summon is capped: how far one reaches on a given gap is the agent’s call. What a rung means in behaviour — and where each band opens — is provisional: the evidence is still being gathered.';

/* -------------------------------------------------------------------------
   Install & launch — real, working commands only.

   Agent Plugins standardises the package layout, not one universal client
   registration command. The portable installer is therefore the primary
   route: it puts one plugin and one local marketplace on disk, prints both
   paths, and leaves client configuration to the client. The examples below
   are pinned compatibility checks, not a claim that these five clients are
   the portability boundary.

   Claude's public marketplace flow remains a tested compatibility route. It
   is deliberately modelled separately from the harness-neutral installer so
   the site does not teach a Claude-only flow as the universal one.
   ------------------------------------------------------------------------- */

export interface ClientRegistration {
  id: string;
  name: string;
  /** Version used by the pinned compatibility probe. */
  testedVersion: string;
  commands: readonly string[];
  note: string;
}

const AGENT_PLUGIN_INSTALL_COMMAND =
  'curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.sh | sh';

const AGENT_PLUGIN_INSTALL_COMMAND_PS1 =
  'irm https://gaia-research.github.io/gaia-skill-heaven/install-agent-plugin.ps1 | iex';

const AGENT_PLUGIN_ROOT = '$HOME/.local/share/gaia-skill-heaven-agent-plugin';
const AGENT_PLUGIN_MARKETPLACE = `${AGENT_PLUGIN_ROOT}/marketplace`;
const AGENT_PLUGIN_DIRECTORY = `${AGENT_PLUGIN_MARKETPLACE}/plugins/skill-heaven`;

/** Pinned client registration examples from plugins/skill-heaven/PROBE.md. */
export const CLIENT_REGISTRATIONS: readonly ClientRegistration[] = [
  {
    id: 'codex',
    name: 'Codex',
    testedVersion: '0.146.0',
    commands: [
      `codex plugin marketplace add "${AGENT_PLUGIN_MARKETPLACE}"`,
      'codex plugin add skill-heaven@gaia-skill-heaven',
    ],
    note: 'Registers the installed marketplace, then enables the plugin.',
  },
  {
    id: 'grok',
    name: 'Grok',
    testedVersion: '1.0.5',
    commands: [`grok plugin install "${AGENT_PLUGIN_DIRECTORY}" --trust`],
    note: 'Loads the installed plugin directory with explicit trust.',
  },
  {
    id: 'hermes',
    name: 'Hermes',
    testedVersion: '0.20.0',
    commands: [
      `hermes plugins install "file://${AGENT_PLUGIN_DIRECTORY}" --enable`,
    ],
    note: 'Installs the local Git-backed plugin artifact and enables it.',
  },
  {
    id: 'pi',
    name: 'Pi',
    testedVersion: '0.84.2',
    commands: [`pi install "${AGENT_PLUGIN_DIRECTORY}" --approve`],
    note: 'Loads the Pi adapter from the installed plugin directory.',
  },
];

export const INSTALL = {
  /** Primary — one portable package, with client registration kept explicit. */
  agentPlugin: {
    command: AGENT_PLUGIN_INSTALL_COMMAND,
    marketplaceDirectory: AGENT_PLUGIN_MARKETPLACE,
    pluginDirectory: AGENT_PLUGIN_DIRECTORY,
    note:
      'Primary path. Installs one portable Agent Plugin and a local marketplace, then prints both directories. Any Agent Plugins client can load the installed plugin directory; client registration stays explicit because the standard defines the package, not one universal install command.',
    clientNote:
      'The pinned examples below show tested client registration. They are compatibility evidence, not the boundary of supported Agent Plugins clients.',
    clients: CLIENT_REGISTRATIONS,
  },
  /** PowerShell equivalent of the Agent Plugin installer. */
  agentPluginPs1: {
    command: AGENT_PLUGIN_INSTALL_COMMAND_PS1,
    note: 'Windows path. Same portable Agent Plugin, installed via PowerShell.',
  },
  /** Compatibility alias retained for existing install panels. */
  plugin: [AGENT_PLUGIN_INSTALL_COMMAND] as const,
  pluginNote:
    'Primary path. Installs one portable Agent Plugin and a local marketplace, then prints both directories. Point any Agent Plugins client at the printed plugin directory and use that client’s own registration command.',
  /** Tested Claude Code compatibility — a client route, not the universal install. */
  claudeMarketplace: {
    testedVersion: '2.1.357',
    commands: [
      '/plugin marketplace add gaia-research/gaia-skill-heaven',
      '/plugin install skill-heaven@gaia-skill-heaven',
    ] as const,
    note:
      'Tested on Claude Code 2.1.357 from a clean install (see the production page). This client-owned route is available; it is not the harness-neutral Agent Plugin installer.',
  },
  /** Optional — the standalone source-built launcher doors. */
  sh: 'curl -fsSL https://gaia-research.github.io/gaia-skill-heaven/install.sh | sh',
  shNote:
    'Secondary path. Installs the standalone *-zero launcher doors independently of the plugin. It never installs a harness; use it when you want to start a clean launcher from a shell.',
  /** PowerShell equivalent of the launcher-only installer. */
  shPs1: 'irm https://gaia-research.github.io/gaia-skill-heaven/install.ps1 | iex',
  shPs1Note: 'Windows path. Installs the standalone *-zero launcher doors via PowerShell.',
  uninstall: '$HOME/.local/share/gaia-skill-heaven/uninstall.sh',
  uninstallPs1: '$env:LOCALAPPDATA\\gaia-skill-heaven\\uninstall.ps1',
} as const;

export type Platform = 'posix' | 'windows';

export const PLATFORM_COMMANDS: Record<
  Platform,
  {
    agentPlugin: string;
    launchers: string;
    sigil: string;
  }
> = {
  posix: {
    agentPlugin: AGENT_PLUGIN_INSTALL_COMMAND,
    launchers: INSTALL.sh,
    sigil: '$',
  },
  windows: {
    agentPlugin: AGENT_PLUGIN_INSTALL_COMMAND_PS1,
    launchers: 'irm https://gaia-research.github.io/gaia-skill-heaven/install.ps1 | iex',
    sigil: '>',
  },
};

export interface Door {
  id: string;
  pkg: string;
  harness: string;
  status: 'flagship' | 'prototype';
  launch: string;
}

export const DOORS: Door[] = [
  { id: 'claude', pkg: 'claude-zero', harness: 'Claude Code', status: 'flagship', launch: 'claude-zero' },
  { id: 'pi', pkg: 'pi-zero', harness: 'pi', status: 'prototype', launch: 'pi-zero' },
  { id: 'codex', pkg: 'codex-zero', harness: 'Codex', status: 'prototype', launch: 'codex-zero' },
  { id: 'hermes', pkg: 'hermes-zero', harness: 'Hermes', status: 'prototype', launch: 'hermes-zero' },
  { id: 'grok', pkg: 'grok-zero', harness: 'Grok', status: 'prototype', launch: 'grok-zero' },
  { id: 'agy', pkg: 'agy-zero', harness: 'Antigravity', status: 'prototype', launch: 'agy-zero' },
];

/* -------------------------------------------------------------------------
   Measured evidence — real benchmark results. Two numbers, never averaged.
   ------------------------------------------------------------------------- */

export const DOSES = {
  native: 28_379,
  productFloor: 20_176,
  benchmarkFloor: 19_661,
  deltaVsNative: '−28.9%',
  doorCost: 515,
  note: 'Two numbers, never averaged — the floor you can prove, and the floor you actually ship.',
  /**
   * These are HISTORICAL measurements: Claude Code 2.1.216, 2026-07-24, taken
   * before the bundled summon MCP server was admitted to the product floor
   * (#143). The shipped floor now carries exactly one MCP server whose tool
   * schema is not priced here. Say so wherever the numbers appear.
   */
  measuredOn: { claude: '2.1.216', date: '2026-07-24' },
  scope:
    'Measured on Claude Code 2.1.216 (2026-07-24), before the bundled summon MCP server was admitted to the product floor. The shipped floor now adds that one server; its dose is not re-priced here.',
} as const;

/* -------------------------------------------------------------------------
   The session story
   ------------------------------------------------------------------------- */

export const SESSION_ROWS = [
  { id: 'code-review', origin: 'repo', tokens: 1_840, mounted: true },
  { id: 'tdd', origin: 'repo', tokens: 2_210, mounted: true },
  { id: 'diagnose', origin: 'repo', tokens: 1_460, mounted: true },
  { id: 'mattpocock/to-prd', origin: 'skill-tree', tokens: 2_380, mounted: false },
  { id: 'obra/systematic-debugging', origin: 'skill-tree', tokens: 1_920, mounted: false },
  { id: 'addy-osmani/performance-optimization', origin: 'skill-tree', tokens: 2_640, mounted: false },
] as const;

export const HOUSES = [
  {
    id: 'research',
    room: 'Room 01 · the lab',
    name: 'Gaia Research',
    blurb: 'The HH Index, the benchmark method, and the ledger every dose on this page came out of.',
    action: 'Read the method',
    href: 'https://research.gaiaskilltree.com',
    hue: 'var(--sh-house-research)',
  },
  {
    id: 'tree',
    room: 'Room 02 · the registry',
    name: 'Gaia Skill Tree',
    blurb: 'The curated set Hell routes over and Heaven converges from.',
    action: 'Browse the tree',
    href: 'https://gaiaskilltree.com',
    hue: 'var(--sh-house-tree)',
  },
  {
    id: 'heaven',
    room: 'Room 03 · you are here',
    name: 'Gaia Skill Heaven',
    blurb: 'The four surfaces. Composes flags, execs your harness, writes nothing you have to clean up.',
    action: 'Pick a door above',
    href: null,
    hue: 'var(--sh-violet)',
  },
] as const;

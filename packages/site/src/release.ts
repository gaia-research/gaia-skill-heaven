/**
 * Release truth for the evidence page (`/tested`).
 *
 * Every line here is either a verified fact with a named source, or an explicit
 * statement of what is NOT claimed. Nothing is a forecast, a testimonial or a
 * count of users. The page renders this file and invents nothing.
 *
 * The two statuses are kept apart on purpose — see the header of `product.ts`:
 *
 *   • the TOOL is LIVE: it installs from GitHub `main`, and a fresh install was
 *     verified end to end (`RECEIPT`);
 *   • the RESEARCH is PROVISIONAL where the evidence says so (`NOT_CLAIMED`).
 *
 * Sources of record: gaia-skill-heaven#116 (final RAGSXE matrix, 2026-10-03),
 * #172 (this release's acceptance), SPEC INV-10, docs/SEP-2640-CONFORMANCE.md,
 * packages/core/bench/adjudication/README.md, and
 * `scripts/release-acceptance.mjs` (the reproducible receipt).
 */

const REPO = 'https://github.com/gaia-research/gaia-skill-heaven';

export const RELEASE = {
  status: 'LIVE',
  /** `plugins/skill-heaven/plugin.json` — read back from a clean install. */
  pluginVersion: '0.1.14',
  updated: '2026-12-25',
  links: {
    program: `${REPO}/issues/116`,
    acceptance: `${REPO}/issues/172`,
    permissions: `${REPO}/issues/144`,
    mcp: `${REPO}/issues/143`,
    authority: `${REPO}/issues/85`,
    pi: `${REPO}/issues/173`,
    standards: `${REPO}/issues/120`,
    research: 'https://github.com/gaia-research/gaia-research/issues/207',
    script: `${REPO}/blob/main/scripts/release-acceptance.mjs`,
    spec: `${REPO}/blob/main/docs/SPEC.md`,
  },
} as const;

export interface Shipped {
  id: string;
  title: string;
  /** what it is, in one or two sentences — measured or verified claims only */
  claim: string;
  /** the evidence or the boundary that keeps the claim honest */
  proof: string;
  /** the record itself, where it is not one of the two receipts */
  source?: { label: string; href: string };
}

export const SHIPPED: readonly Shipped[] = [
  {
    id: 'summon',
    title: 'Summon on demand',
    claim: 'A skill enters your context for one session, from its source, with nothing installed. /summon works in every mode.',
    proof: '0.1.14: one real summon brought one skill into a temporary folder and returned a card. 0.1.16: repeated through the installed bundle. Nothing was run.',
  },
  {
    // docs/evidence/armed-discovery-2026-12-24/results.json: heaven-0.1.9 and preflight-heaven (3 + 5 sessions,
    // every call a preview), and the three held- cells (9 larger tasks, 9 small ones; a skill was read in 7).
    id: 'modes',
    title: 'Heaven suggests, Hell goes looking',
    claim:
      'With Heaven on, Claude Code searched in 8 of 8 sessions and brought nothing in. With Hell on, it looked for a skill by itself before 9 of 9 larger tasks, and before none of 9 small ones.',
    proof:
      'Claude Code 2.1.357, 2026-12-24, one model, nobody at the keyboard. Heaven was 0.1.9; Hell had the wording that ships since 0.1.10. In two of the nine it brought a skill in and never opened it.',
    source: { label: 'The counts, in issue 210', href: `${REPO}/issues/210#issuecomment-8049518865` },
  },
  {
    id: 'retrieval',
    title: 'Local matching, honest refusal',
    claim:
      'Ranking happens on your machine and is repeatable: it matches words (BM25F), with no model call. It reads the live list. If that can’t be reached, it uses the last list it saved, or a copy of 400 skills inside the plugin (built 2026-10-30). A request with no fit is refused, not forced.',
    proof: 'Both versions: a nonsense request returned a refusal and no candidate. Fetching a chosen skill does use the network.',
  },
  {
    id: 'plugin',
    title: 'Install, upgrade, remove',
    claim:
      'One package with five commands. 0.1.14 was installed from the public download, upgraded through 0.1.15 to 0.1.16, and removed again. 0.1.14 was also installed from scratch into Claude Code 2.1.357.',
    proof: 'The installed engine equalled the repository byte for byte. The checks of 0.1.16 with the six agents ran without an account: structure and dry runs on pinned versions, not sessions.',
  },
  {
    id: 'mcp',
    title: 'One bundled server, two tools',
    claim:
      'The engine is one small server that ships inside the plugin, with two tools: summon, and campaign for Skill Ultra plans. There is no package to download and no build step.',
    proof: '0.1.14: two rebuilds from source gave the same bytes. 0.1.16: the installed server listed exactly those two tools.',
  },
  {
    id: 'reference',
    title: 'Reference, not authority',
    claim:
      'What comes back is reference material. It can’t change the task, outrank your instructions, approve a command or widen a permission. Hostile text in a request or a skill’s name is quoted, so it can’t pose as the plugin’s own words.',
    proof: '0.1.14: 20 installed commands, skills and screens, and every returned card, were scanned for wording that claims authority. None had any.',
  },
  {
    id: 'clean-room',
    title: 'A clean start with claude-zero',
    claim:
      'claude-zero starts Claude Code without your settings sources and with a strict list of MCP servers. Project skills, project hooks and other MCP servers stay out of that session.',
    proof:
      '0.1.14, live: a planted MCP server, project skill and project hook were all absent. That your own enabled plugins stay out was checked on the launch plan only: the test account had none.',
  },
  {
    id: 'permissions',
    title: 'Your permission flags win',
    claim:
      'A permission flag you give claude-zero wins. If you configured a default mode, that one setting comes along, and nothing else does. Broken settings stop the launch with a clear error.',
    proof:
      '0.1.14, live: an explicit plan mode and an explicit bypass flag each won. Carrying a configured default over was checked on the launch plan only: the test account had none.',
  },
  {
    id: 'benchmark',
    title: 'A frozen test set, partly reviewed',
    claim:
      'The 100-request test set was written by a machine and is frozen. It is fair for comparing two versions of the search, and it is not proof of quality. People have confirmed 30 answers and corrected 6; 8 are uncertain and 56 are unreviewed.',
    proof: 'Uncertain and unreviewed cases never score. An absolute claim may cite only the 30 confirmed cases, with that number beside it.',
  },
  {
    id: 'arbor',
    title: 'Evidence records, read only',
    claim:
      'The plugin carries a byte-for-byte copy of the Gaia Skill Tree’s evidence records, called Arbor, pinned to commit 9b4d9b98 (captured 2026-11-16). Missing evidence stays missing: no field is invented.',
    proof: '0.1.14: the shipped copy loaded with its 22 subjects and 3 declared edges, and the summoned skill was matched to its record by content.',
  },
  {
    id: 'fail-closed',
    title: 'Unclear evidence counts for nothing',
    claim:
      'Evidence has to be governed, pinned to exact content and matched to the conditions before it may affect anything. The one benchmark-backed record we ship, for obra/receiving-code-review, is inconclusive, so it changes nothing.',
    proof: '0.1.14: ranking and refusal were identical with and without that record. Only the disclosure differed.',
  },
  {
    id: 'standards',
    title: 'MCP skills extension, as far as it goes',
    claim:
      'The skills extension of MCP (SEP-2640) has its own tests: cache fields, confinement, refusal of links and odd files, a 16 MiB limit, and no fetching or running while listing.',
    proof: 'The base protocol of 2026-07-28 is not claimed: the pinned SDK still negotiates 2025-11-25, and a test holds that line.',
  },
];

export interface NotClaimed {
  id: string;
  /** `unproven` titles finish the sentence "Nobody has shown that…"; `unbuilt` ones name a thing. */
  kind: 'unproven' | 'unbuilt';
  title: string;
  body: string;
  /** where our own documents say it in their own terms */
  source?: { label: string; href: string };
}

/** What nobody has shown, and what does not exist yet. Rendered as plainly as the checks. */
export const NOT_CLAIMED: readonly NotClaimed[] = [
  {
    id: 'outcome',
    kind: 'unproven',
    title: 'your work gets better',
    body: 'Whether a session with a summoned skill does better work than one without has not been measured. The benchmark for it isn’t built.',
  },
  {
    id: 'rungs',
    kind: 'unproven',
    title: 'more skills help',
    body: 'No step on the line has been shown to beat another, and nobody has plotted how results change as more skills come in. What each step does is provisional, and so is where Heaven and Hell begin.',
  },
  {
    id: 'composition',
    kind: 'unproven',
    title: 'the best skill comes first',
    body: 'The order comes from matching words only. What a skill has done before doesn’t count yet, although our own spec asks for it.',
    source: { label: 'INV-10 in the spec', href: `${REPO}/blob/main/docs/SPEC.md` },
  },
  {
    id: 'inconclusive',
    kind: 'unproven',
    title: 'any one skill works',
    body: 'We ship one benchmark-backed record. It is inconclusive, and that is not positive evidence: one case, five paired runs, three ties, one win each way.',
  },
  {
    id: 'ultra',
    kind: 'unproven',
    title: 'an Ultra plan gets finished',
    body: 'The founder’s supervised run in Claude Code passed, but it was a partial one: a vague goal, and the questions that came after. There is no record of a plan approved and worked to its end.',
    source: { label: 'Issue 126', href: `${REPO}/issues/126` },
  },
  {
    id: 'band',
    kind: 'unbuilt',
    title: 'Evidence that steers the search',
    body: 'A record about a skill is reported, not applied. It never reorders, rescores or filters what you get.',
  },
  {
    id: 'stamps',
    kind: 'unbuilt',
    title: 'Stamps for Heaven and Hell',
    body: 'The plan is to mark each skill as fit for one or the other. No skill has a mark yet, and the search ranks on relevance alone.',
  },
];

/**
 * What was checked for the newest release (docs/RELEASE-ACCEPTANCE.md, receipt of
 * 2026-12-25 at 389a1e69). It is not the full run below: no signed-in Claude Code
 * session. The summon and the refusal were asked of the installed engine directly,
 * with no agent and no model. `RELEASE` and `RECEIPT` keep naming the last version
 * that had a session.
 */
export const LATEST = {
  pluginVersion: '0.1.16',
  date: '2026-12-25',
  receipt: `${REPO}/blob/main/docs/RELEASE-ACCEPTANCE.md`,
  /** Harness versions of the automated checks: structural or dry-run, no account, no session. */
  pinned: { claude: '2.1.357', codex: '0.179.0', grok: '1.0.116', hermes: '1.0.8', pi: '1.10.0', agy: '1.5.2' } as Record<string, string>,
  /** The one signed-in session of this release. It covered a single fix (#342), not the product. */
  signedIn: { id: 'agy', version: '1.6.4' },
} as const;

/** Reproducible receipt of the fresh-install acceptance. Regenerate with
 *  `node scripts/release-acceptance.mjs`; do not edit by hand. */
export const RECEIPT = {
  /** GitHub `main` at the time of the run — the commit that was installed. */
  commit: '012593f66860ee5a44c902c9a41546de32eeb38c',
  date: '2026-12-25',
  claude: '2.1.357',
  node: 'v22.24.0',
  platform: 'Linux (linux x64)',
  pluginVersion: '0.1.14',
  liveModel: 'claude-sonnet-5-6',
  passed: 82,
  total: 82,
  /** What the 82 leave out. The script never turns a mode on, never opens a console and starts only Claude Code;
   *  the last one was new in that version (docs/RELEASE-ACCEPTANCE.md, receipt of 0.1.14). */
  notCovered: 'Heaven, Hell or Ultra at work, the console, the other agents, and the reason it gives when a summon fails',
  groups: [
    {
      title: 'Fresh install',
      items: [
        'The public installer ran into a throwaway home and config directory, and registered the Claude plugin.',
        'skill-heaven 0.1.14 is listed and enabled, installed into the throwaway config directory.',
        'Five commands, five skills, exactly one MCP server (skill-summon).',
        'Installed bytes equal the repository at the tested commit.',
        'The MCP bundle is current: two consecutive rebuilds from source changed nothing.',
      ],
    },
    {
      title: 'The installed launcher’s plan',
      items: [
        'Strict MCP allowlist on, with one session-local config declaring exactly one server — the installed bundle.',
        'Settings sources evicted; the installed door plugin mounted.',
        'A configured defaultMode is the only thing inherited; allow/deny rules, hooks, env, MCP, plugins and directories did not leak.',
        'Explicit --permission-mode and --dangerously-skip-permissions are forwarded verbatim and win.',
        'Malformed settings fail with exit 2 and a named reason, and no plan is emitted.',
      ],
    },
    {
      title: 'The bundled MCP, over stdio, no model',
      items: [
        'Exactly two tools, summon and campaign. Server instructions and tool description state the reference-data boundary; neither carries an authority phrase.',
        'A real summon materialized one skill and returned a card: relevance-only ranking, “not a grant”, no authority phrase.',
        'The Arbor cache loaded with its 22 subjects and 3 declared edges; the candidate joined its record by content pin, and the record was disclosed as not applicable.',
        'The band judgment is reported, not applied: no direction, relevance untouched, inapplicable evidence fails closed.',
        'Ranking and refusal are identical with and without the Arbor record; a nonsense query is an honest refusal.',
        '20 installed commands, skills and ladder renderings scanned: no authority phrase.',
      ],
    },
    {
      title: 'Live Claude Code sessions',
      items: [
        'One MCP server (connected) with its two tools, summon and campaign; the five plugin commands present.',
        'A synthetic ambient MCP server, project skill and project hook were absent. The login’s settings.json listed no enabled plugins, so this live run does not test that such plugins stay out.',
        'The door plugin was mounted from the fresh install (Claude’s own built-in plugins aside).',
        'No default mode was configured, so none was injected; the project’s plan mode did not leak.',
        'A real summon call returned a reference card.',
        'An explicit --permission-mode plan and an explicit bypass flag each won over the inherited mode.',
      ],
    },
    {
      title: 'Nothing was modified',
      items: [
        'The installed plugin tree was byte-identical after every run.',
        'The operator’s settings.json was unchanged, and their plugin registries never referenced the throwaway install.',
        'The repository checkout was untouched.',
      ],
    },
  ],
} as const;

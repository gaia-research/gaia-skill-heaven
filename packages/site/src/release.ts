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
 * No version number is typed here. The plugin's comes from its manifest, and what
 * the last full check ran on comes from the record that the check wrote itself:
 * `node scripts/release-acceptance.mjs --release --record`. A sentence that needs a
 * version to be true belongs in docs/RELEASE-ACCEPTANCE.md, which is dated.
 *
 * Sources of record: gaia-skill-heaven#116 (final RAGSXE matrix, 2026-10-03),
 * docs/RELEASE-ACCEPTANCE.md, SPEC INV-10, docs/SEP-2640-CONFORMANCE.md and
 * packages/core/bench/adjudication/README.md.
 */
import manifest from '../../../plugins/skill-heaven/plugin.json' with { type: 'json' };
import record from './data/receipt.json' with { type: 'json' };

const REPO = 'https://github.com/gaia-research/gaia-skill-heaven';

export const RELEASE = {
  /** What a visitor installs today, read from the plugin's own manifest when the site is built. */
  pluginVersion: manifest.version,
  links: {
    research: 'https://github.com/gaia-research/gaia-research/issues/207',
    script: `${REPO}/blob/main/scripts/release-acceptance.mjs`,
    receipts: `${REPO}/blob/main/docs/RELEASE-ACCEPTANCE.md`,
  },
} as const;

export interface Shipped {
  id: string;
  title: string;
  /** what it is, in one or two sentences — measured or verified claims only */
  claim: string;
  /** the evidence or the boundary that keeps the claim honest */
  proof: string;
  /** the record itself, where it is not the last full check */
  sources?: readonly { label: string; href: string }[];
}

export const SHIPPED: readonly Shipped[] = [
  {
    id: 'summon',
    title: 'Summon on demand',
    claim: 'A skill enters your context for one session, from its source, with nothing installed. /summon works in every mode.',
    proof: 'In the last full check, one real summon brought one skill into a temporary folder and returned a card. Nothing was run.',
  },
  {
    // docs/evidence/two-directions-2026-12-26/results.json; test/site-truth.test.ts counts it again
    id: 'heaven',
    title: 'Heaven narrows it down with you',
    claim:
      'With Heaven on, a vague request got questions first in 31 of 31 sessions: nothing was changed, and no skill was brought in. After one answer, the agent started editing in 5 of 5. Where the person had brought in a skill that interviews, it kept asking and changed nothing, in 16 of 16.',
    proof:
      'Live sessions in Claude Code with one model and made-up projects. We wrote the person’s lines. Without a mode the agent also asked first, in 9 of 10. Nobody judged whether the work came out better.',
    sources: [{ label: 'The sessions, counted', href: `${REPO}/tree/main/docs/evidence/two-directions-2026-12-26` }],
  },
  {
    // docs/evidence/armed-discovery-2026-12-24/results.json: the three held- cells (9 larger tasks, 9 small ones;
    // a skill was read in 7); docs/evidence/two-directions-2026-12-26/results.json: the vague ones
    id: 'hell',
    title: 'Hell goes looking by itself',
    claim:
      'With Hell on, the agent looked for a skill by itself before 9 of 9 larger tasks, and before none of 9 small ones. Given an open idea, it brought skills in by itself in 5 of 5 sessions. When a request could mean two things, it asked which first, in 10 of 10.',
    proof:
      'Live sessions in Claude Code with one model and nobody at the keyboard. In two of the nine it brought a skill in and never opened it. After an answer about signups, it looked in 5 of 5 and found nothing close enough in 4.',
    sources: [
      { label: 'The larger and small tasks', href: `${REPO}/issues/210#issuecomment-8049518865` },
      { label: 'The vague requests', href: `${REPO}/tree/main/docs/evidence/two-directions-2026-12-26` },
    ],
  },
  {
    id: 'retrieval',
    title: 'Local matching, honest refusal',
    claim:
      'Ranking happens on your machine and is repeatable: it matches words (BM25F), with no model call. It reads the live list. If that can’t be reached, it uses the last list it saved, or a copy of 400 skills inside the plugin (built 2026-10-30). A request with no fit is refused, not forced.',
    proof: 'A nonsense request returned a refusal and no candidate. Fetching a chosen skill does use the network.',
  },
  {
    id: 'plugin',
    title: 'Install, upgrade, remove',
    claim:
      'One package with five commands. It was installed from the public download into a clean Claude Code. It was also upgraded across two versions, and removed again.',
    proof: 'The installed files equalled the repository byte for byte. The automated checks with the other agents have no account: they test structure and dry runs, not sessions.',
  },
  {
    id: 'mcp',
    title: 'One bundled server, two tools',
    claim:
      'The engine is one small server that ships inside the plugin, with two tools: summon, and campaign for Skill Ultra plans. There is no package to download and no build step.',
    proof: 'Two rebuilds from source gave the same bytes, and the installed server listed exactly those two tools.',
  },
  {
    id: 'reference',
    title: 'Reference, not authority',
    claim:
      'What comes back is reference material. It can’t change the task, outrank your instructions, approve a command or widen a permission. Hostile text in a request or a skill’s name is quoted, so it can’t pose as the plugin’s own words.',
    proof: '20 installed commands, skills and screens, and every returned card, were scanned for wording that claims authority. None had any.',
  },
  {
    id: 'clean-room',
    title: 'A clean start with claude-zero',
    claim:
      'claude-zero starts Claude Code without your settings sources and with a strict list of MCP servers. Project skills, project hooks and other MCP servers stay out of that session.',
    proof:
      'In live sessions, a planted MCP server, project skill and project hook were all absent. That your own enabled plugins stay out was checked on the launch plan only: the test account had none.',
  },
  {
    id: 'permissions',
    title: 'Your permission flags win',
    claim:
      'A permission flag you give claude-zero wins. If you configured a default mode, that one setting comes along, and nothing else does. Broken settings stop the launch with a clear error.',
    proof:
      'In live sessions, an explicit plan mode and an explicit bypass flag each won. Carrying a configured default over was checked on the launch plan only: the test account had none.',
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
    proof: 'The shipped copy loaded with its 22 subjects and 3 declared edges, and the summoned skill was matched to its record by content.',
  },
  {
    id: 'fail-closed',
    title: 'Unclear evidence counts for nothing',
    claim:
      'Evidence has to be governed, pinned to exact content and matched to the conditions before it may affect anything. The one benchmark-backed record we ship, for obra/receiving-code-review, is inconclusive, so it changes nothing.',
    proof: 'Ranking and refusal were identical with and without that record. Only the disclosure differed.',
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
    body: 'No step on the line has been shown to beat another, and nobody has plotted how results change as more skills come in. What each step changes is unproven, and starting Heaven at low and Hell at high is provisional.',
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
    body: 'The founder’s supervised run in Claude Code passed, but it was a partial one: a vague goal, and the questions that came after. There is no record of a plan approved and worked to its end. Ultra also needs a form that only you can answer. Pi can’t show one, in Antigravity it never appeared, and in Codex, Grok and Hermes nobody has run a plan.',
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
 * The last full check: a fresh install of GitHub `main`, the launcher, the server and live Claude Code
 * sessions. The numbers are the script's own; the words below say what it covered and what it left out.
 */
export const RECEIPT = {
  ...record,
  /** The script never turns a mode on, never opens a console and starts only Claude Code (docs/RELEASE-ACCEPTANCE.md). */
  notCovered: 'Heaven, Hell or Ultra at work, the console, the other agents, and the reason it gives when a summon fails',
  groups: [
    {
      title: 'Fresh install',
      items: [
        'The public installer ran into a throwaway home and config directory, and registered the Claude plugin.',
        'The plugin is listed and enabled, installed into the throwaway config directory.',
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

/** False from a version bump until the full check has run on that version: the pages then say so. */
export const CHECKED = RECEIPT.pluginVersion === RELEASE.pluginVersion;

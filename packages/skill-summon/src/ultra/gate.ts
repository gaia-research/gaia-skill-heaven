// The Skill Ultra summon gate (#126 reshape). Kept small on purpose:
// - a human-led skill (INV-U6) comes in only when the approved plan names it for
//   a stated situation, the person widened the plan to it, or the person picked
//   it (at a converge question or in the server's own form);
// - on the automatic path, a skill from outside the canonical Tree, or one whose
//   SKILL.md could not be read, is not delivered (D-047); one from a local folder
//   comes in when the person asks for it (#391, SPEC 3.3), and so does the saved copy
//   of one whose repository cannot be reached (#396);
// - on the automatic path, a skill matching what the person excluded from the
//   plan (N14(2)) is not delivered, before any other check (#444);
// - everything else is allowed. A model-led skill the plan does not name is an
//   unplanned summon: allowed and recorded, never refused.
import { isAbsolute } from "node:path";

import type { ArborSubjectReport, IndexedSkill } from "skill-zero";

import { DEFAULT_SKILL_SOURCE } from "../data/configured-source.js";
import type { NamedSkill } from "../domain/types.js";
import { notReached } from "../summon/card.js";
import type { OfflineCopy } from "../summon/session.js";

export type GateRequestPath = "automatic" | "person-requested";
export type GateCardLane = "human-led" | "model-led" | "unclassified";

export type SummonGateCard = Readonly<{
  skillId: string;
  lane: GateCardLane;
  /** True when retrieved from an unreviewed external source outside the canonical Skill Tree. */
  externalUnreviewedSource?: boolean;
  /** Set with `externalUnreviewedSource` when that source is a folder or file on this machine: which one. */
  localFolder?: string;
  /** The repository could not be reached, and this is the last commit saved for the link (#396). */
  offlineCopy?: OfflineCopy;
  /** Set when the skill's own SKILL.md had to be read and could not be: a short, path-free reason. */
  payloadUninspectable?: string;
  /** The skill's `links.github`, so an exclusion naming its repository matches (#444). */
  github?: string;
}>;

export type UltraGateDecision =
  | Readonly<{ allowed: true; planned: boolean }>
  | Readonly<{
      allowed: false;
      code: "excluded" | "human-led" | "external-source" | "local-folder" | "offline-copy" | "payload-uninspectable";
      reason: string;
      /** With `local-folder` and `offline-copy`: the skill is human-led as well, so the person's question says both. */
      humanLed?: true;
    }>;

export function evaluateUltraGate(input: {
  card: SummonGateCard;
  requestPath: GateRequestPath;
  humanLedAllowed: readonly string[];
  plannedSkills: readonly string[];
  /** The folders or files the person said yes to in this call. The parts of a suite can come from them too. */
  foldersAllowed?: readonly string[] | undefined;
  /** The person said yes to saved copies of repositories that cannot be reached, in this call. */
  offlineAllowed?: boolean | undefined;
  /** What the person ruled out in the approved plan (#444). */
  excluded?: readonly string[] | undefined;
  /** The campaign record cannot be read, so its exclusions are unknown: nothing comes in automatically. */
  exclusionsUnknown?: boolean | undefined;
}): UltraGateDecision {
  const { card, requestPath } = input;
  // First of all: no form is offered for something the person already ruled out (#444).
  if (requestPath === "automatic") {
    const ruledOut = matchExclusion(input.excluded ?? [], { id: card.skillId, github: card.github });
    if (ruledOut !== undefined) {
      return {
        allowed: false,
        code: "excluded",
        reason: `${card.skillId} matches what the person excluded from this campaign ("${ruledOut}"), so it is not summoned while the campaign runs. Do not offer it again. If the person changes their mind, it can come in once this campaign is finished or stopped.`,
      };
    }
  }
  // First, and for a skill the person said yes to as well: what the plan or the person cleared by its
  // id was the Tree's skill, and not a folder's, until the question named that folder (#391).
  if (card.localFolder !== undefined && !input.foldersAllowed?.includes(card.localFolder)) {
    const humanLed = card.lane === "human-led";
    return {
      allowed: false,
      code: "local-folder",
      reason: `${card.skillId} ${humanLed ? "is human-led and " : ""}comes from a local folder, not from the canonical Skill Tree, so it is not summoned automatically; the person can ask for it by name.`,
      ...(humanLed ? { humanLed } : {}),
    };
  }
  // Also for a skill the person said yes to: until the question said so, they expect the current one (#396).
  if (card.offlineCopy !== undefined && input.offlineAllowed !== true) {
    const humanLed = card.lane === "human-led";
    return {
      allowed: false,
      code: "offline-copy",
      reason: `The repository of ${card.skillId} ${notReached(card.offlineCopy)}, and the saved copy (commit ${card.offlineCopy.commit}, last seen on ${card.offlineCopy.at}) can be out of date, so it is not summoned automatically; the person can ask for it by name.`,
      ...(humanLed ? { humanLed } : {}),
    };
  }
  if (requestPath === "automatic") {
    if (card.lane === "human-led" && !input.humanLedAllowed.includes(card.skillId)) {
      return {
        allowed: false,
        code: "human-led",
        reason: `${card.skillId} is human-led, and the approved plan does not name it. Ask the person at a converge question; if they pick it, pass it with their answer (step answers[].skill), or ask to widen the plan.`,
      };
    }
    if (input.exclusionsUnknown === true) {
      return {
        allowed: false,
        code: "excluded",
        reason: `This session's campaign record cannot be read, so what the person excluded cannot be checked and ${card.skillId} is not summoned. The person can end the session and start a new campaign.`,
      };
    }
    if (card.payloadUninspectable !== undefined) {
      return { allowed: false, code: "payload-uninspectable", reason: `${card.skillId}'s SKILL.md could not be read (${card.payloadUninspectable}), so it is not summoned.` };
    }
    if (card.externalUnreviewedSource === true && card.localFolder === undefined) {
      return { allowed: false, code: "external-source", reason: `${card.skillId} comes from a source outside the canonical Skill Tree, so a campaign does not summon it. The person can ask for it once this campaign is finished or stopped.` };
    }
  }
  return { allowed: true, planned: input.plannedSkills.includes(card.skillId) };
}

/** `owner/repo` from a GitHub URL (blob, tree, `.git` or bare), lowercased; undefined otherwise. */
function githubRepository(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.toLowerCase() !== "github.com") return undefined;
    const [owner, repo] = parsed.pathname.split("/").filter(Boolean);
    if (!owner || !repo) return undefined;
    return `${owner}/${repo.replace(/\.git$/i, "")}`.toLowerCase();
  } catch {
    return undefined;
  }
}

/**
 * An exclusion entry as written: case, `@`, a GitHub URL or `git@github.com:` form
 * (cut to `owner/repo`), `.git`, a trailing `/` or `/*` do not matter.
 */
function normalizeExclusion(entry: string): string {
  // String operations only: the entry is the person's text, relayed (no backtracking regex).
  let e = entry.trim().toLowerCase();
  if (e.startsWith("@")) e = e.slice(1);
  const prefixes = ["https://www.github.com/", "http://www.github.com/", "https://github.com/", "http://github.com/", "www.github.com/", "github.com/", "git@github.com:"];
  const prefix = prefixes.find((p) => e.startsWith(p));
  if (prefix !== undefined) e = e.slice(prefix.length).split("/").filter(Boolean).slice(0, 2).join("/");
  if (e.endsWith("/*")) e = e.slice(0, -2);
  let end = e.length;
  while (end > 0 && e[end - 1] === "/") end -= 1;
  e = e.slice(0, end);
  if (e.endsWith(".git")) e = e.slice(0, -4);
  return e;
}

/**
 * The first exclusion entry a skill matches, as the person wrote it, or undefined (#444).
 * An entry matches the skill's id (`owner/name`), its owner, its name, its repository
 * (`owner/repo` from `links.github`) or that repository's name, so "gstack" rules out
 * every skill delivered from garrytan/gstack. Prose that names none of these matches nothing.
 */
export function matchExclusion(excluded: readonly string[], skill: Readonly<{ id: string; github?: string | undefined }>): string | undefined {
  const id = skill.id.trim().toLowerCase();
  const owner = id.includes("/") ? id.split("/")[0]! : undefined;
  const repository = githubRepository(skill.github);
  const name = id.includes("/") ? id.slice(id.indexOf("/") + 1) : undefined;
  const names = new Set([id, owner, name, repository, repository?.split("/")[0], repository?.split("/")[1]].filter((n): n is string => Boolean(n)));
  return excluded.find((entry) => {
    const e = normalizeExclusion(entry);
    return e.length > 0 && names.has(e);
  });
}

type GateArborReport = Readonly<{
  localFolder?: string | undefined;
  lenses: { claims: Pick<ArborSubjectReport["lenses"]["claims"], "availability"> };
  claims: readonly Pick<ArborSubjectReport["claims"][number], "facet">[];
}>;

/**
 * A skill's own `disable-model-invocation` flag, read as YAML would read a
 * boolean: true or the YAML 1.1 spellings yes/on/y, any case, quoted or not,
 * with an optional trailing comment. Anything else (false, no, off, n, empty,
 * prose) is not set. `readSkillFrontmatter` hands back raw strings.
 */
function isYamlTrue(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== "string") return false;
  const unquoted = stripYamlQuotes(stripYamlComment(value).trim());
  const bare = unquoted.trim().toLowerCase();
  return bare === "true" || bare === "yes" || bare === "on" || bare === "y";
}

function isLineTerminator(char: string): boolean {
  return char === "\n" || char === "\r" || char === "\u2028" || char === "\u2029";
}

/**
 * Drops a trailing ` # comment`: the first `#` that follows whitespace on the
 * last line. One linear pass over the frontmatter string, which is skill-author
 * input — a backtracking regex here was polynomial on long runs of spaces.
 */
function stripYamlComment(text: string): string {
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (isLineTerminator(text[i]!)) lastLineStart = i + 1;
  }
  for (let i = Math.max(lastLineStart, 1); i < text.length; i += 1) {
    if (text[i] === "#" && /\s/u.test(text[i - 1]!)) return text.slice(0, i);
  }
  return text;
}

/** `"yes"` or `'yes'` → `yes`; a single-line value only, as YAML reads it. */
function stripYamlQuotes(text: string): string {
  if (text.length < 2) return text;
  const quote = text[0];
  if ((quote !== '"' && quote !== "'") || text[text.length - 1] !== quote) return text;
  const inner = text.slice(1, -1);
  for (const char of inner) if (isLineTerminator(char)) return text;
  return inner;
}

export function classifyCardLane(params: {
  doc?: Pick<IndexedSkill, "invocation"> | null;
  skill?: Pick<NamedSkill, "invocation" | "frontmatter"> | null;
  arbor?: GateArborReport | null;
}): GateCardLane {
  const { doc, skill, arbor } = params;
  const frontmatterDisableModel = isYamlTrue(
    skill?.frontmatter?.["disable-model-invocation"],
  );

  // (1) Its own disable-model-invocation flag, or the index/skill says invocation: human:
  if (
    frontmatterDisableModel ||
    doc?.invocation === "human" ||
    skill?.invocation === "human"
  ) {
    return "human-led";
  }

  // (2) Arbor carries any human-led claim for it, also when a model-led claim is present:
  if (
    arbor?.lenses?.claims?.availability === "consulted" &&
    arbor.claims.some((claim) => claim.facet === "human-led")
  ) {
    return "human-led";
  }

  // (3) Arbor says model-led only, or the index/skill says invocation: model. A local folder's
  // own claim can restrict a skill (2), but never clear one for the model-led lane (#391):
  if (
    (arbor?.localFolder === undefined && arbor?.lenses?.claims?.availability === "consulted" &&
      arbor.claims.some((claim) => claim.facet === "model-led")) ||
    doc?.invocation === "model" ||
    skill?.invocation === "model"
  ) {
    return "model-led";
  }

  // (4) Otherwise unclassified (treated as model-led by the gate):
  return "unclassified";
}

/**
 * The canonical Tree is the default source's origin, however it was configured:
 * the root, a path under it (the legacy TREE_URL/TREE_NAMED_URL projection URLs
 * point at `/graph/...` there), or a trailing slash. The origin must be https,
 * with no credentials; any other origin, a plain-http one, a lookalike host or
 * something that is not a URL is outside the Tree.
 */
function isCanonicalTreeOrigin(source: string): boolean {
  try {
    const url = new URL(source);
    const canonical = new URL(DEFAULT_SKILL_SOURCE);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.origin === canonical.origin
    );
  } catch {
    return false;
  }
}

export function isExternalUnreviewedSource(
  source: string,
  canonicalTree?: boolean,
): boolean {
  if (canonicalTree === false) return true;
  if (isCanonicalTreeOrigin(source)) return false;
  // Index storage or Arbor availability says nothing about who curated it.
  return true;
}

export function resolveGateCard(params: {
  skillId: string;
  doc?: (Pick<IndexedSkill, "invocation"> & { links?: { github?: string | undefined } }) | null;
  skill?: (Pick<NamedSkill, "invocation" | "frontmatter"> & { links?: Record<string, unknown> }) | null;
  arbor?: GateArborReport | null;
  source: string;
  canonicalTree?: boolean | undefined;
  payloadUninspectable?: string | undefined;
  /** The files are a saved copy from this folder, which nothing vouches for, wherever the catalog came from (#391). */
  savedCopy?: string | undefined;
  offlineCopy?: OfflineCopy | undefined;
}): SummonGateCard {
  const github = params.doc?.links?.github ?? params.skill?.links?.github;
  const externalUnreviewedSource = params.savedCopy !== undefined || isExternalUnreviewedSource(
    params.source,
    params.canonicalTree,
  );
  return Object.freeze({
    skillId: params.skillId,
    lane: classifyCardLane({
      doc: params.doc,
      skill: params.skill,
      arbor: params.arbor,
    }),
    ...(externalUnreviewedSource ? { externalUnreviewedSource: true } : {}),
    ...(params.savedCopy !== undefined
      ? { localFolder: params.savedCopy }
      : externalUnreviewedSource && isAbsolute(params.source) ? { localFolder: params.source } : {}),
    ...(params.offlineCopy !== undefined ? { offlineCopy: params.offlineCopy } : {}),
    ...(params.payloadUninspectable !== undefined
      ? { payloadUninspectable: params.payloadUninspectable }
      : {}),
    ...(typeof github === "string" && github ? { github } : {}),
  });
}

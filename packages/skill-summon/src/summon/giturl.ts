/**
 * Port of `_parse_github_url` from gaia-skill-tree's `gaia_cli/install.py`
 * (the canonical `gaia install` implementation). Keep this in exact parity
 * with that function — see docs/SKILL-HELL.md "Install parity".
 */

export type ParsedGithubUrl = {
  repoUrl: string;
  branch: string | null;
  subpath: string;
};

// Patterns are start-anchored only (mirrors Python's re.match), not
// end-anchored — the trailing `(.*)` is greedy so it always consumes to the
// end of the (already trailing-slash-stripped) string anyway.
const BLOB_URL =
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.*)/;
const TREE_URL = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)(.*)/;
const REPO_URL = /^https:\/\/github\.com\/([^/]+)\/([^/]+)/;

/** No link needs more, and a longer one takes long to check and helps nobody in a message. */
export const LINK_LIMIT = 2000;
export const LINK_TOO_LONG = "an address cannot be longer than 2,000 characters";

/**
 * Parse a GitHub URL into { repoUrl, branch, subpath }.
 *
 * - blob/branch/path -> if path ends in `.md`, subpath is its dirname;
 *   otherwise the path is used verbatim.
 * - tree/branch[/path] -> subpath is the path verbatim (tree/ always points
 *   at a directory, never a dirname step).
 * - bare repo URL -> subpath is "".
 * - an address that starts with a dash, or of more than 2,000 characters -> refused.
 * - anything else -> passed through unchanged as { repoUrl: url, branch:
 *   null, subpath: "" }.
 */
export function parseGithubUrl(url: string): ParsedGithubUrl {
  if (url.length > LINK_LIMIT) throw new Error(LINK_TOO_LONG);
  // Stripped with a loop rather than `/\/+$/`: that regex backtracks
  // quadratically on a string of many `/` that does not end the match.
  let trimmed = url;
  while (trimmed.endsWith("/")) trimmed = trimmed.slice(0, -1);
  if (trimmed.startsWith("-")) throw new Error("an address cannot start with a dash");

  const blobMatch = BLOB_URL.exec(trimmed);
  if (blobMatch) {
    const [, owner, repo, branch, filePath] = blobMatch as unknown as [
      string,
      string,
      string,
      string,
      string,
    ];
    const decodedPath = decodeGithubPath(filePath);
    const subpath = decodedPath.endsWith(".md") ? dirname(decodedPath) : decodedPath;
    return {
      repoUrl: `https://github.com/${owner}/${repo}.git`,
      branch,
      subpath,
    };
  }

  const treeMatch = TREE_URL.exec(trimmed);
  if (treeMatch) {
    const [, owner, repo, branch, rest] = treeMatch as unknown as [
      string,
      string,
      string,
      string,
      string,
    ];
    return {
      repoUrl: `https://github.com/${owner}/${repo}.git`,
      branch,
      subpath: decodeGithubPath(rest.replace(/^\/+/, "")),
    };
  }

  const repoMatch = REPO_URL.exec(trimmed);
  if (repoMatch) {
    const [, owner, repo] = repoMatch as unknown as [string, string, string];
    return {
      repoUrl: `https://github.com/${owner}/${repo}.git`,
      branch: null,
      subpath: "",
    };
  }

  return { repoUrl: trimmed, branch: null, subpath: "" };
}

/**
 * The server an address names, to remember that it did not answer. Never throws: git takes addresses
 * that are no URL, and one that is wrong is for git to refuse. Without a host it is the address itself.
 */
export function hostOf(repoUrl: string): string {
  try {
    const { host } = new URL(repoUrl);
    if (host !== "") return host.toLowerCase();
  } catch {
    // For instance git@host:path or git@[::1]:path, or a port that is none.
  }
  return /^(?:[^/@:\s[\]]+@)?(\[[^/\s[\]]+\]|[^/@:\s[\]]+):(?!\/\/)/u.exec(repoUrl)?.[1]?.toLowerCase() ?? repoUrl;
}

function dirname(filePath: string): string {
  const index = filePath.lastIndexOf("/");
  return index === -1 ? "" : filePath.slice(0, index);
}

/** Decode URL paths before confinement checks, then reject traversal at parse time. */
function decodeGithubPath(value: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch (error) {
    throw new Error(`GitHub URL contains an invalid encoded path: ${errorMessage(error)}`);
  }
  if (decoded.includes("\0") || decoded.startsWith("/") || decoded.startsWith("\\")) {
    throw new Error(`GitHub URL contains an absolute subpath: ${value}`);
  }

  let depth = 0;
  for (const segment of decoded.split(/[\\/]/u)) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (depth === 0) throw new Error(`GitHub URL subpath escapes the repository: ${value}`);
      depth--;
    } else {
      depth++;
    }
  }
  return decoded;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

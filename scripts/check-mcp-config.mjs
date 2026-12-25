#!/usr/bin/env node
// Packaging gate for the plugin's MCP declarations (#40).
//
//   node scripts/check-mcp-config.mjs [pluginDir]   (default: plugins/skill-heaven)
//
// Rejects MCP declarations the package cannot honestly ship: shapes outside the
// Agent Plugins 1.0.0 MCP schema, placeholders a client would leave literal,
// paths that escape the plugin root, and embedded credentials. It accepts the
// host-managed references a client actually resolves (Claude Code's
// `${user_config.*}` and `${VAR}`), so a secret can be wired by reference
// without its value entering the repository.
//
// Rules are taken from https://agent-plugins.org/specification (v1.0.0, §7.2 MCP
// servers, §9 placeholder expansion) and its mcp.schema.json, vendored here as
// code: CI has no network dependency and the repo keeps zero runtime deps.
//
// Client shims (.mcp.json, .codex.mcp.json, mcp_config.json) are held to the
// stdio subset each client has been probed with (plugins/skill-heaven/PROBE.md).
// A remote transport in a shim is reported as unprobed, not as invalid. Whether
// the portable package may ship a remote (streamable-http / sse) server at all is
// not decided; the portable check validates such a declaration against the
// specification and the secret rules, and goes no further.
//
// Findings never echo a matched secret value.

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, posix, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const MCP_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json";

/** @typedef {"portable" | "claude" | "codex" | "agy"} Flavor */
/** @typedef {{ file: string, path: string, message: string }} Finding */

/**
 * Each MCP file the plugin ships, the client that reads it, and the placeholders
 * that client expands in it. Anything else that looks like `${...}` would reach
 * the server as literal text, so it is rejected.
 * @type {Record<string, Flavor>}
 */
export const MCP_FILES = {
  "mcp.json": "portable",
  ".mcp.json": "claude",
  ".codex.mcp.json": "codex",
  "mcp_config.json": "agy",
};

/** @type {Record<Flavor, { placeholders: RegExp[], commandRoots: string[], hostRefs: boolean, transports: string[], typeRequired: boolean, envVars?: boolean }>} */
const FLAVORS = {
  // Agent Plugins 1.0.0 §9.2: only PLUGIN_ROOT / PLUGIN_DATA expand; all other
  // placeholder-like text MUST remain literal.
  portable: { placeholders: [/^PLUGIN_ROOT$/, /^PLUGIN_DATA$/], commandRoots: ["./"], hostRefs: false, transports: ["stdio", "streamable-http", "sse"], typeRequired: true },
  // Claude Code plugin .mcp.json: plugin-root/data, userConfig and environment
  // references are resolved by the host, including in `command`. The portable
  // names PLUGIN_ROOT / PLUGIN_DATA are not set by Claude Code and would expand
  // to nothing, so they are excluded from the env-reference form.
  claude: {
    placeholders: [/^CLAUDE_PLUGIN_ROOT$/, /^CLAUDE_PLUGIN_DATA$/, /^user_config\.[A-Za-z0-9_]+$/, /^(?!PLUGIN_(?:ROOT|DATA)(?::-|$))[A-Za-z_][A-Za-z0-9_]*(?::-[^}]*)?$/],
    commandRoots: ["${CLAUDE_PLUGIN_ROOT}/"],
    hostRefs: true,
    transports: ["stdio"],
    typeRequired: false,
  },
  // Codex resolves the shim relative to the plugin root; no placeholders probed. It passes a
  // server only the variables named in `env_vars` (probed on 0.179.0, #374).
  codex: { placeholders: [], commandRoots: ["./"], hostRefs: false, transports: ["stdio"], typeRequired: false, envVars: true },
  // Antigravity expands ${PLUGIN_ROOT} itself (docs/AGENT-PLUGIN.md).
  agy: { placeholders: [/^PLUGIN_ROOT$/], commandRoots: [], hostRefs: false, transports: ["stdio"], typeRequired: false },
};

// Agent Plugins 1.0.0 transports, plus Claude Code's own name for remote HTTP.
const KNOWN_TRANSPORTS = ["stdio", "streamable-http", "sse", "http"];
const STDIO_KEYS = ["type", "command", "args", "env", "cwd"];
const REMOTE_KEYS = ["type", "url", "headers"];
const RESERVED_ENV = ["PLUGIN_ROOT", "PLUGIN_DATA"];

// Narrow portable exception (#377): Hermes drops user env vars and only forwards
// values declared in mcp.json. Allow ONLY this exact non-secret key/value pair
// under mcpServers.<name>.env — never general ${VAR} interpolation, never under
// another key, and never in args/cwd/headers.
const PORTABLE_ENV_EXCEPTIONS = Object.freeze({
  SKILL_HEAVEN_ZERO_CUTS_SETTING: "${SKILL_HEAVEN_ZERO_CUTS}",
});

// Credential formats with a distinctive shape. Deliberately specific: a
// generic entropy test would flag paths and hashes and teach people to ignore it.
/** @type {[string, RegExp][]} */
const SECRET_PATTERNS = [
  ["private key block", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
  ["Anthropic/OpenAI-style API key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ["GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/],
  ["AWS access key id", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["JSON Web Token", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  // Token-shaped tail only: prose ("Basic authentication mode") and a
  // host-managed reference ("Bearer ${VAR}") do not match.
  ["literal Authorization credential", /^\s*(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}\s*$/i],
  ["URL with embedded user credentials", /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i],
];

// A name segment that marks the value as a credential (env keys, header names).
const SENSITIVE_SEGMENT = /^(?:TOKEN|TOKENS|SECRET|SECRETS|PASSWORD|PASSWORDS|PASSWD|PASS|PWD|PASSPHRASE|APIKEY|APIKEYS|CREDENTIAL|CREDENTIALS|AUTH|AUTHORIZATION|COOKIE|BEARER|PAT)$/i;

// A final segment that says the value is *about* a credential, not the credential
// (TOKEN_FILE, AUTH_MODE, SECRET_PATH, AUTH_URL). Credentials inside such a value
// are still caught by SECRET_PATTERNS (e.g. a URL with user info).
const NON_SECRET_QUALIFIER = /^(?:FILE|PATH|DIR|URL|URI|ENDPOINT|MODE|TYPE|ENABLED|DISABLED)$/i;

/**
 * Split on separators and camelCase boundaries. A bare `KEY` segment counts only
 * as the final segment (API_KEY, X-Api-Key, SERVICE_KEY) and not after PUBLIC,
 * so SSH_KEY_PATH or PUBLIC_KEY are not treated as credentials.
 * @param {string} name
 */
export function isSensitiveName(name) {
  const segments = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").split(/[^A-Za-z0-9]+/).filter(Boolean);
  return segments.some(
    (segment, i) =>
      (SENSITIVE_SEGMENT.test(segment) && !NON_SECRET_QUALIFIER.test(segments[segments.length - 1] ?? "")) ||
      (/^keys?$/i.test(segment) && i === segments.length - 1 && !/^public$/i.test(segments[i - 1] ?? "")),
  );
}

/** @param {string} value @returns {string | null} */
export function secretKind(value) {
  for (const [kind, pattern] of SECRET_PATTERNS) if (pattern.test(value)) return kind;
  // A literal value under a credential-named URL query parameter (?client_secret=…, ?key=…).
  for (const m of value.matchAll(/[?&]([^=&#\s]+)=([^&#\s]*)/g)) {
    if (isSensitiveName(m[1] ?? "") && (m[2] ?? "").length > 0) return "URL query credential";
  }
  return null;
}

/** @param {string} value */
function placeholders(value) {
  return [...value.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1] ?? "");
}

/**
 * A whole-value host-managed reference with no inline default, optionally after
 * an HTTP auth scheme ("Bearer ${VAR}").
 * @param {string} value
 */
function isHostRef(value) {
  return /^(?:(?:Bearer|Basic|Token)\s+)?\$\{(?:user_config\.[A-Za-z0-9_]+|[A-Za-z_][A-Za-z0-9_]*)\}$/i.test(value.trim());
}

/**
 * The literal text a value carries once the placeholders a client resolves are
 * taken out. An inline default (`${VAR:-text}`) is literal text and stays.
 * @param {string} value @param {RegExp[]} supported
 */
function literalText(value, supported) {
  return value.replace(/\$\{([^}]*)\}/g, (m, /** @type {string} */ p) => {
    if (!supported.some((re) => re.test(p))) return m;
    const at = p.indexOf(":-");
    return at >= 0 ? p.slice(at + 2) : "";
  });
}

/** Every string leaf of a value, with its path. @param {string} path @param {unknown} value @returns {[string, string][]} */
function stringLeaves(path, value) {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => stringLeaves(`${path}[${i}]`, v));
  if (isObject(value)) return Object.entries(value).flatMap(([k, v]) => stringLeaves(`${path}.${k}`, v));
  return [];
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Lexical containment of the part of a path after its root. @param {string} rest */
function escapesRoot(rest) {
  const normal = posix.normalize(`/root/${rest.replace(/\\/g, "/")}`);
  return normal !== "/root" && normal !== "/root/" && !normal.startsWith("/root/");
}

/**
 * Validate one parsed MCP declaration document.
 * @param {unknown} doc
 * @param {{ file?: string, flavor?: Flavor, userConfigKeys?: string[] | null }} [options]
 * @returns {Finding[]}
 */
export function validateMcpConfig(doc, { file = "mcp.json", flavor = "portable", userConfigKeys = null } = {}) {
  /** @type {Finding[]} */
  const findings = [];
  const rules = FLAVORS[flavor];
  /** @param {string} path @param {string} message */
  const fail = (path, message) => findings.push({ file, path, message });

  if (!rules) {
    fail("", `unknown MCP file flavor ${JSON.stringify(flavor)}`);
    return findings;
  }
  if (!isObject(doc)) {
    fail("", "must be a JSON object");
    return findings;
  }

  const topKeys = flavor === "portable" ? ["$schema", "mcpServers"] : ["mcpServers"];
  for (const key of Object.keys(doc)) if (!topKeys.includes(key)) fail(key, `unsupported top-level key (allowed: ${topKeys.join(", ")})`);
  if (flavor === "portable" && doc.$schema !== MCP_SCHEMA) fail("$schema", `must be ${MCP_SCHEMA}`);
  if (!isObject(doc.mcpServers)) {
    fail("mcpServers", "must be an object of server declarations");
    return findings;
  }

  for (const [name, server] of Object.entries(doc.mcpServers)) {
    const at = `mcpServers.${name}`;
    if (name.length === 0) fail(at, "server name must be non-empty");
    if (!isObject(server)) {
      fail(at, "server declaration must be an object");
      continue;
    }

    // A declaration rejected for its transport is still scanned for credentials,
    // so the first report is complete.
    const rejectTransport = (/** @type {string} */ message) => {
      fail(`${at}.type`, message);
      for (const [path, value] of stringLeaves(at, server)) {
        const kind = secretKind(literalText(value, rules.placeholders));
        if (kind) fail(path, `embeds a credential (${kind}); reference a host-managed value instead`);
      }
      for (const field of ["env", "headers"]) {
        const entries = server[field];
        if (!isObject(entries)) continue;
        for (const [key, value] of Object.entries(entries)) {
          if (isSensitiveName(key) && typeof value === "string" && value.length > 0 && !secretKind(value) && !(rules.hostRefs && isHostRef(value))) {
            fail(`${at}.${field}.${key}`, `credential-named "${key}" holds a literal value`);
          }
        }
      }
    };
    const type = server.type === undefined ? (rules.typeRequired ? undefined : "stdio") : server.type;
    if (type === undefined) {
      rejectTransport('is required ("stdio", "streamable-http" or "sse")');
      continue;
    }
    if (typeof type !== "string" || !KNOWN_TRANSPORTS.includes(type)) {
      rejectTransport(`unsupported transport ${JSON.stringify(type)}`);
      continue;
    }
    if (!rules.transports.includes(type)) {
      rejectTransport(
        flavor === "portable"
          ? `transport "${type}" is not an Agent Plugins 1.0.0 transport (stdio, streamable-http, sse)`
          : `transport "${type}" has not been probed for the ${flavor} client; only ${rules.transports.join(", ")} is supported here`,
      );
      continue;
    }

    const allowed = type === "stdio" ? [...STDIO_KEYS, ...(rules.envVars ? ["env_vars"] : [])] : REMOTE_KEYS;
    for (const key of Object.keys(server)) if (!allowed.includes(key)) fail(`${at}.${key}`, `unsupported key for a ${type} server (allowed: ${allowed.join(", ")})`);

    /**
     * Every string a client may pass to a process or a network peer.
     * @param {string} path @param {unknown} value @param {{ expands: boolean, sensitiveName?: string }} ctx
     */
    const checkString = (path, value, { expands, sensitiveName }) => {
      if (typeof value !== "string") {
        fail(path, "must be a string");
        return;
      }
      // Placeholders the client resolves are references, not values: scan the
      // text around them (postgres://app:${DB_PASSWORD}@db is a reference).
      const literal = expands ? literalText(value, rules.placeholders) : value;
      const kind = secretKind(literal);
      if (kind) fail(path, `embeds a credential (${kind}); reference a host-managed value instead`);
      if (placeholders(value).some((p) => p.includes("${"))) fail(path, "nested placeholders are not expanded; the inner reference would reach the server literally");
      for (const p of placeholders(value)) {
        const supported = expands && rules.placeholders.some((re) => re.test(p));
        if (!supported) {
          fail(path, `placeholder \${${p}} is not expanded here by the ${flavor} client and would reach the server literally`);
        } else if (p.startsWith("user_config.") && userConfigKeys && !userConfigKeys.includes(p.slice("user_config.".length))) {
          fail(path, `references undeclared userConfig option "${p.slice("user_config.".length)}"`);
        } else if (p.includes(":-") && sensitiveName) {
          fail(path, `credential-named "${sensitiveName}" must not carry an inline default`);
        }
      }
      if (sensitiveName && value.length > 0 && !kind && !(rules.hostRefs && isHostRef(value))) {
        fail(path, `credential-named "${sensitiveName}" holds a literal value; ${rules.hostRefs ? "use a host-managed ${VAR} or ${user_config.*} reference" : "this file has no host-managed reference mechanism, so leave it to the client"}`);
      }
    };

    if (type === "stdio") {
      const { command, args, env, cwd } = server;
      if (typeof command !== "string" || command.length === 0) {
        fail(`${at}.command`, "is required and must be a non-empty string");
      } else {
        // §7.2.1: one executable token, bare name or ./-relative, never expanded.
        if (command === "." || command === "..") fail(`${at}.command`, "must name an executable, not a directory");
        if (/\s/.test(command)) fail(`${at}.command`, "must be a single executable token, not a shell command string");
        // Claude Code resolves a ./ command against the session's directory, not
        // the plugin, so only flavors that root ./ at the plugin list it.
        const commandRoot = rules.commandRoots.find((r) => command.startsWith(r));
        const rest = commandRoot === undefined ? "" : command.slice(commandRoot.length);
        if (placeholders(rest).length || (commandRoot === undefined && placeholders(command).length)) {
          fail(`${at}.command`, rules.commandRoots.some((r) => r.startsWith("${")) ? `may only start with ${rules.commandRoots.join(" or ")}; no other placeholder is expanded` : "must not contain placeholders (command is never expanded)");
        } else if (/[/\\]$/.test(command)) {
          fail(`${at}.command`, "must name an executable, not a directory");
        } else if (command.includes("/") || command.includes("\\")) {
          if (commandRoot === undefined) fail(`${at}.command`, `must be a bare executable name or start with ${rules.commandRoots.join(" or ") || "nothing else here"}`);
          else if (escapesRoot(rest)) fail(`${at}.command`, "escapes the plugin root");
          else if (posix.normalize(`/${rest.replace(/\\/g, "/")}`) === "/") fail(`${at}.command`, "must name an executable, not the plugin root directory");
        }
        const kind = secretKind(command);
        if (kind) fail(`${at}.command`, `embeds a credential (${kind})`);
      }
      if (args !== undefined) {
        if (!Array.isArray(args)) fail(`${at}.args`, "must be an array of strings");
        else args.forEach((arg, i) => checkString(`${at}.args[${i}]`, arg, { expands: true }));
      }
      if (env !== undefined) {
        if (!isObject(env)) fail(`${at}.env`, "must be an object of strings");
        else
          for (const [key, value] of Object.entries(env)) {
            // §9.2 reserves these names in the portable file only; other clients do not set them.
            if (flavor === "portable" && RESERVED_ENV.includes(key)) fail(`${at}.env.${key}`, "is reserved; the client supplies it");
            if (
              flavor === "portable" &&
              Object.prototype.hasOwnProperty.call(PORTABLE_ENV_EXCEPTIONS, key) &&
              value === PORTABLE_ENV_EXCEPTIONS[/** @type {keyof typeof PORTABLE_ENV_EXCEPTIONS} */ (key)]
            ) {
              continue;
            }
            checkString(`${at}.env.${key}`, value, { expands: true, sensitiveName: isSensitiveName(key) ? key : undefined });
          }
      }
      if (rules.envVars && server.env_vars !== undefined) {
        const names = server.env_vars;
        if (!Array.isArray(names)) fail(`${at}.env_vars`, "must be an array of variable names");
        else
          names.forEach((name, i) => {
            const path = `${at}.env_vars[${i}]`;
            checkString(path, name, { expands: false });
            if (typeof name === "string" && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail(path, "must be a variable name");
          });
      }
      if (cwd !== undefined) {
        checkString(`${at}.cwd`, cwd, { expands: true });
        if (typeof cwd === "string") {
          const root = cwd === "." ? "" : (/^(?:\.\/|\$\{(?:CLAUDE_)?PLUGIN_(?:ROOT|DATA)\}(?:\/|$))/.exec(cwd)?.[0] ?? null);
          if (root === null || (cwd === "." && flavor === "portable")) fail(`${at}.cwd`, "must be ./-relative or rooted at the plugin root/data placeholder");
          else if (escapesRoot(cwd.slice(root.length))) fail(`${at}.cwd`, "escapes the plugin root");
        }
      }
    } else {
      const { url, headers } = server;
      if (typeof url !== "string" || url.length === 0) {
        fail(`${at}.url`, "is required and must be a non-empty string");
      } else {
        checkString(`${at}.url`, url, { expands: false });
        /** @type {URL | null} */
        let parsed = null;
        try {
          parsed = new URL(url);
        } catch {
          fail(`${at}.url`, "must be an absolute URL");
        }
        if (parsed) {
          const host = parsed.hostname.replace(/\.$/, "").toLowerCase();
          const loopback = host === "localhost" || /^127(?:\.\d{1,3}){3}$/.test(host) || host === "[::1]" || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host);
          if (!["http:", "https:"].includes(parsed.protocol)) fail(`${at}.url`, "must be http or https");
          else if (parsed.protocol === "http:" && !loopback) fail(`${at}.url`, "non-loopback endpoints must use https");
          if ((parsed.username || parsed.password) && !secretKind(url)) fail(`${at}.url`, "must not contain user information");
          if (parsed.hash) fail(`${at}.url`, "must not contain a fragment");
        }
      }
      if (headers !== undefined) {
        if (!isObject(headers)) fail(`${at}.headers`, "must be an object of strings");
        else {
          /** @type {Set<string>} */
          const seen = new Set();
          for (const [key, value] of Object.entries(headers)) {
            if (seen.has(key.toLowerCase())) fail(`${at}.headers.${key}`, "duplicates a header name (case-insensitive)");
            seen.add(key.toLowerCase());
            checkString(`${at}.headers.${key}`, value, { expands: false, sensitiveName: isSensitiveName(key) ? key : undefined });
          }
        }
      }
    }
  }
  return findings;
}

/** @param {string} path */
function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * Validate every MCP declaration a plugin directory ships.
 * @param {string} pluginRoot
 * @returns {{ checked: string[], findings: Finding[] }}
 */
export function checkPluginMcp(pluginRoot) {
  /** @type {Finding[]} */
  const findings = [];
  /** @type {string[]} */
  const checked = [];

  if (!existsSync(join(pluginRoot, "mcp.json"))) findings.push({ file: "mcp.json", path: "", message: "portable MCP declaration is missing" });

  /** @param {string} rel @returns {unknown} */
  const readJson = (rel) => {
    try {
      return JSON.parse(readFileSync(join(pluginRoot, rel), "utf8"));
    } catch {
      findings.push({ file: rel, path: "", message: "does not parse as JSON" });
      return undefined;
    }
  };

  /** @type {Record<string, unknown>} */
  const manifests = {};
  for (const rel of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "plugin.json"]) {
    if (existsSync(join(pluginRoot, rel))) manifests[rel] = readJson(rel);
  }
  const claude = manifests[".claude-plugin/plugin.json"];
  /** @type {string[] | null} */
  // No (or no parseable) Claude manifest means no option is declared, so every
  // ${user_config.*} reference is undeclared.
  const userConfigKeys = isObject(claude) && isObject(claude.userConfig) ? Object.keys(claude.userConfig) : [];

  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string} rel @param {Flavor} flavor */
  const checkFile = (rel, flavor) => {
    const key = `${flavor}:${rel}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (!checked.includes(rel)) checked.push(rel);
    if (!real(join(pluginRoot, rel)).startsWith(real(pluginRoot) + sep)) {
      findings.push({ file: rel, path: "", message: "resolves outside the plugin" });
      return;
    }
    const doc = readJson(rel);
    if (doc === undefined) return;
    const own = validateMcpConfig(doc, { file: rel, flavor, userConfigKeys: flavor === "claude" ? userConfigKeys : null });
    findings.push(...own);
    // The parsed object hides what JSON.parse drops (an overwritten duplicate
    // key) and object keys; scan the file text too.
    if (!own.some((f) => f.message.startsWith("embeds a credential"))) {
      const kind = secretKind(literalText(readFileSync(join(pluginRoot, rel), "utf8"), FLAVORS[flavor].placeholders));
      if (kind) findings.push({ file: rel, path: "", message: `file text embeds a credential (${kind})` });
    }
  };

  for (const [name, flavor] of Object.entries(MCP_FILES)) if (existsSync(join(pluginRoot, name))) checkFile(name, flavor);

  // Servers a client manifest declares itself: inline, or by a path to another
  // declaration file. The portable manifest has no such field (Agent Plugins
  // 1.0.0 fixes mcp.json), so one there is unsupported.
  /** @type {[string, Flavor | null][]} */
  const declaring = [[".claude-plugin/plugin.json", "claude"], [".codex-plugin/plugin.json", "codex"], ["plugin.json", null]];
  for (const [rel, flavor] of declaring) {
    const manifest = manifests[rel];
    if (!isObject(manifest) || manifest.mcpServers === undefined) continue;
    const decl = manifest.mcpServers;
    if (flavor === null) {
      findings.push({ file: rel, path: "mcpServers", message: "the portable manifest does not declare MCP servers; Agent Plugins 1.0.0 reads them from mcp.json" });
    } else if (isObject(decl)) {
      findings.push(...validateMcpConfig({ mcpServers: decl }, { file: rel, flavor, userConfigKeys: flavor === "claude" ? userConfigKeys : null }));
    } else if (typeof decl === "string" || (Array.isArray(decl) && decl.every((d) => typeof d === "string"))) {
      for (const ref of typeof decl === "string" ? [decl] : decl) {
        const target = posix.normalize(ref.replace(/\\/g, "/"));
        if (!ref.startsWith("./") || escapesRoot(ref.slice(2))) {
          findings.push({ file: rel, path: "mcpServers", message: `declaration path ${JSON.stringify(ref)} must be ./-relative inside the plugin` });
        } else if (!existsSync(join(pluginRoot, target)) || !statSync(join(pluginRoot, target)).isFile()) {
          findings.push({ file: rel, path: "mcpServers", message: `declaration path ${JSON.stringify(ref)} is not a file` });
        } else if (!real(join(pluginRoot, target)).startsWith(real(pluginRoot) + sep)) {
          findings.push({ file: rel, path: "mcpServers", message: `declaration path ${JSON.stringify(ref)} resolves outside the plugin` });
        } else {
          checkFile(target, flavor);
        }
      }
    } else {
      findings.push({ file: rel, path: "mcpServers", message: "must be an object of servers or a ./-relative path to a declaration file" });
    }
  }
  // A file that looks like MCP wiring but that no known location or manifest
  // points at is an unsupported declaration in itself.
  for (const name of readdirSync(pluginRoot)) {
    if (/mcp/i.test(name) && /\.json$/i.test(name) && !checked.includes(name)) {
      findings.push({ file: name, path: "", message: "unrecognised MCP declaration file; no client is probed to read it" });
    }
  }
  return { checked, findings };
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((a) => a.startsWith("-"))) {
    console.error("usage: node scripts/check-mcp-config.mjs [pluginDir]");
    process.exit(2);
  }
  const root = resolve(args[0] ?? fileURLToPath(new URL("../plugins/skill-heaven/", import.meta.url)));
  const { checked, findings } = checkPluginMcp(root);
  for (const f of findings) console.error(`✗ ${f.file}${f.path ? ` ${f.path}` : ""}: ${f.message}`);
  if (findings.length) {
    console.error(`MCP config check failed: ${findings.length} finding(s) in ${root}`);
    process.exit(1);
  }
  console.log(`✓ MCP config check passed: ${checked.join(", ")}`);
}

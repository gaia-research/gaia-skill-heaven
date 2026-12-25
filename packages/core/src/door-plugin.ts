// The repository's own plugin folder, as a launcher adds it to one session (#375).
//
// Each program reads plugins from somewhere else, so `compile` picks the place. What is the same
// everywhere: the folder is copied into the launcher's disposable session dir, never into the
// person's own profile, and only at `zero`.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DOOR_MCP_SERVER_NAME, DOOR_MCP_ZERO_CUTS_ENV_KEY } from "./compile.js";

/**
 * `plugins/skill-heaven` of the checkout that `moduleUrl` (a file in `packages/<door>/src`) is in.
 * install.sh unpacks the whole source tree, so it is there for every supported install. A bare
 * `npm i <door>` has no such folder: then this is undefined, and the launcher starts without it.
 */
export function bundledPluginDir(moduleUrl: string): string | undefined {
  const dir = fileURLToPath(new URL("../../../plugins/skill-heaven", moduleUrl));
  return existsSync(dir) ? dir : undefined;
}

/**
 * The plugin's MCP file with the zero cut filled in, for a program that is not known to pass the
 * person's environment on to a plugin's server. `zeroCuts` is SKILL_HEAVEN_ZERO_CUTS as the
 * launcher has it. The server reads this setting first, so no inherited value overrides it (#374).
 */
export function mcpConfigWithCut(pluginDir: string, file: string, zeroCuts: string | undefined): string {
  const config = JSON.parse(readFileSync(join(pluginDir, file), "utf8")) as {
    mcpServers: Record<string, { env?: Record<string, string> }>;
  };
  const server = config.mcpServers?.[DOOR_MCP_SERVER_NAME];
  if (!server) throw new Error(`${join(pluginDir, file)} declares no ${DOOR_MCP_SERVER_NAME} server`);
  const cut = zeroCuts?.trim().toLowerCase() === "all" ? "all" : "temporary";
  server.env = { ...server.env, [DOOR_MCP_ZERO_CUTS_ENV_KEY]: cut };
  return `${JSON.stringify(config, null, 2)}\n`;
}

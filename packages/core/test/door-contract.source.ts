// The skill source the door contract (#33) summons from: one skill, no network.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WINDOWS, type Sandbox } from "./door-contract.sandbox.js";

const DESCRIPTION = "review code changes";

export interface SkillSource {
  /** What to add to the summon server's environment. */
  env: NodeJS.ProcessEnv;
  close: () => void;
}

/**
 * A folder with the skill. Windows cannot summon from a folder: the engine refuses, because it
 * cannot check there that a file stays inside it. So there, or when asked for, it is a catalog on
 * this machine whose GitHub address git is told to read from a local repository.
 */
export async function skillSource(sb: Pick<Sandbox, "root" | "env">, catalog = WINDOWS): Promise<SkillSource> {
  const source = catalog ? join(sb.root, "remotes", "example", "review.git") : join(sb.root, "source");
  const folder = join(source, "skills", "review");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "SKILL.md"), `---\nname: review\ndescription: ${DESCRIPTION}\n---\nbody\n`);
  if (!catalog) return { env: { SKILL_SOURCE_SETTING: source }, close: () => {} };

  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.invalid", ...args], { cwd: source, env: sb.env, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "--allow-empty", "-qm", "x"); // a second summon in one cell has nothing new

  const generatedAt = "2026-07-16T00:00:00Z";
  const node = { id: "code-review", name: "Code Review", type: "basic", description: DESCRIPTION, prerequisites: [], derivatives: [], evidence: [], status: "active" };
  const skill = {
    id: "example/review",
    name: "review",
    contributor: "example",
    genericSkillRef: node.id,
    status: "named",
    description: DESCRIPTION,
    catalogRef: "example-review",
    tags: [],
    links: { github: "https://github.com/example/review/blob/main/skills/review/SKILL.md" },
    evidence: [],
  };
  const named = { generatedAt, buckets: { [node.id]: [skill] } };
  const server = createServer((request, response) => {
    const body = { "/graph/gaia.json": { generatedAt, skills: [node] }, "/graph/named/index.json": named }[request.url ?? ""];
    response.writeHead(body ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(body ?? {}));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    env: {
      SKILL_SOURCE_SETTING: url, // wins over the address in a door's own file (#378)
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: `url.${pathToFileURL(join(sb.root, "remotes")).href}/.insteadOf`,
      GIT_CONFIG_VALUE_0: "https://github.com/",
    },
    close: () => server.close(),
  };
}

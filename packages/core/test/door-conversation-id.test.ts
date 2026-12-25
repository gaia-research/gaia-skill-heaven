// A door started from a shell of a Claude Code conversation has that conversation's id in its environment.
// The summon server of the session it opens must not get it: it would take over that conversation's session.

import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readHarnessSessionId } from "../../skill-summon/src/summon/session.js";
import { DOORS, type SessionCommands } from "./door-contract.doors.js";
import { REPO, makeSandbox, runDoor, type Sandbox } from "./door-contract.sandbox.js";

let sb: Sandbox | undefined;
afterEach(() => {
  if (sb) rmSync(sb.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  sb = undefined;
});

const copies = DOORS.flatMap((door) => (door.commands.kind === "session-copy" ? [{ door, spec: door.commands as SessionCommands & { kind: "session-copy" } }] : []));

describe("the id of another Claude Code conversation", () => {
  it.each(copies.flatMap(({ door, spec }) => [spec.args, ["--level", "native"]].map((args) => ({ door, spec, args, id: door.id }))))(
    "does not reach the server that $id $args starts",
    async ({ door, spec, args }) => {
      sb = makeSandbox();
      const r = await runDoor(sb, door, args, { CLAUDE_CODE_SESSION_ID: "another-conversation", SKILL_SOURCE: "https://example.com" });
      expect(r.code, r.stderr).toBe(0);
      const harness = Object.fromEntries(readFileSync(join(sb.records, `${door.harness}.env`), "utf8").split("\n").map((line) => /^([^=]+)=(.*)$/.exec(line)?.slice(1) ?? []));
      expect(harness.SKILL_SOURCE, "the rest of the environment is passed on").toBe("https://example.com");
      // Where it is not known what the harness passes on (agy), take it to be everything.
      const names = spec.passes === "everything" || !spec.passes.length ? Object.keys(harness) : spec.passes;
      for (const file of spec.mcpFiles) {
        const declared = JSON.parse(readFileSync(join(REPO, "plugins", "skill-heaven", file), "utf8")).mcpServers["skill-summon"].env ?? {};
        expect(readHarnessSessionId({ ...Object.fromEntries(names.map((name) => [name, harness[name]])), ...declared }), file).toBeUndefined();
      }
    },
  );
});

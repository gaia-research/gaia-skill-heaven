// What a launcher says about the rungs that are picked inside a session (#343).
//
// high|xhigh|max and ultra are not boot postures: a command selects them in-session. A
// launcher may only send people to a command that its own session has, spelled the way the
// harness accepts it. Otherwise it says where the command does exist.

import { HELL_LEVELS } from "./compile.js";

export type LiveCommand = "skill-hell" | "skill-ultra";

export interface LiveRungs {
  /** the launcher's own command, e.g. `pi-zero` */
  door: string;
  /** the harness as people know it, and its command */
  harness: string;
  cli: string;
  /** what comes before the command name in this harness: `/`, `/skill-heaven:` where plugin commands are namespaced, `$skill-heaven:` in Codex */
  prefix: string;
  /** the commands the launcher adds to a session, and the rungs at which it does */
  adds: readonly LiveCommand[];
  at: readonly string[];
}

const commandFor = (level: string): LiveCommand => (level === "ultra" ? "skill-ultra" : "skill-hell");

/** The answer to `--level high|xhigh|max|ultra`: a redirect, never a gate (N13). */
export function liveRungRoute(rungs: LiveRungs, level: string): string {
  const command = commandFor(level);
  const typed = `${rungs.prefix}${command}${level === "ultra" ? "" : ` ${level}`}`;
  return (
    `--level ${level} is a live summon rung, not a boot posture. ` +
    (rungs.adds.includes(command)
      ? `Start ${rungs.door} at ${rungs.at.join("|")}, then select it in-session with ${typed}.`
      : `${rungs.door} does not add the command for it. With the Skill Heaven plugin installed in ${rungs.harness}, ` +
        `start plain \`${rungs.cli}\` and select it in-session with ${typed}.`)
  );
}

/** The `--help` lines for `/summon` itself, for a launcher that adds the plugin when it can (#375). */
export function summonHelp(rungs: LiveRungs): string[] {
  const pad = " ".repeat(21);
  const typed = `${rungs.prefix}summon <what you need>`;
  return rungs.at.length
    ? [`${pad}One skill for this session: ${typed} (at --level ${rungs.at.join("|")})`]
    : [
        `${pad}One skill for one session: ${typed}. ${rungs.door} cannot add it:`,
        `${pad}start plain \`${rungs.cli}\` with the plugin installed in ${rungs.harness}`,
      ];
}

/** What a launcher says at `zero` when the plugin folder is not beside it. */
export function summonMissing(rungs: LiveRungs): string {
  return (
    "/summon is not in this session: there is no plugins/skill-heaven folder beside this launcher. " +
    `With the Skill Heaven plugin installed in ${rungs.harness}, start plain \`${rungs.cli}\` to use it.`
  );
}

/** The two `--help` lines for those rungs. */
export function liveRungHelp(rungs: LiveRungs): string[] {
  const pad = " ".repeat(21);
  const from = (command: LiveCommand): string =>
    `${rungs.prefix}${command}` + (rungs.adds.includes(command) ? ` (at --level ${rungs.at.join("|")})` : ` (needs the plugin in ${rungs.harness})`);
  return [
    `${pad}Hell (${HELL_LEVELS.join("|")}) is selected in-session with ${from("skill-hell")}`,
    `${pad}ultra is the crown rung, selected in-session with ${from("skill-ultra")}`,
  ];
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

// Pi supplies typebox when it loads the adapter; the commands never use it.
vi.mock("typebox", () => ({ Type: new Proxy({}, { get: () => () => ({}) }) }));

const PI_DIR = fileURLToPath(new URL("../plugins/skill-heaven/dev.skill-heaven.pi", import.meta.url));
const ADAPTER = new URL("../plugins/skill-heaven/dev.skill-heaven.pi/skill-heaven.ts", import.meta.url).href;
const SURFACES = ["summon", "skill-zero", "skill-heaven", "skill-hell", "skill-ultra"];

type Handler = (args: string, ctx: unknown) => Promise<void>;

/** What typing `/<surface> <args>` hands to Pi, on a host with these commands. */
async function typed(surface: string, args: string, present: string[]) {
  const commands = new Map<string, Handler>();
  const sent: unknown[][] = [];
  const { default: adapter } = await import(ADAPTER);
  adapter({
    registerTool: () => {},
    registerCommand: (name: string, spec: { handler: Handler }) => commands.set(name, spec.handler),
    getCommands: () => [...present, ...commands.keys()].map((name) => ({ name })),
    sendUserMessage: (...message: unknown[]) => sent.push(message),
    on: () => {},
  });
  expect([...commands.keys()]).toEqual(SURFACES);
  await commands.get(surface)!(args, { waitForIdle: async () => {} });
  expect(sent).toHaveLength(1);
  return sent[0]!;
}

describe("the plugin's Pi commands (#363)", () => {
  it.each(SURFACES)("/%s lets Pi expand the skill when Pi has it", async (surface) => {
    const skill = `skill-heaven-runtime-${surface}`;
    expect(await typed(surface, " a b ", [`skill:${skill}`])).toEqual([`/skill:${skill} a b`, { expandPromptTemplates: true }]);
    expect(await typed(surface, "", [`skill:${skill}`])).toEqual([`/skill:${skill}`, { expandPromptTemplates: true }]);
  });

  // `pi --no-skills` and `pi-zero` at `zero` and `low` drop the plugin's skills; Pi then
  // sends an unknown `/skill:…` line to the model as it is.
  it.each(SURFACES)("/%s sends the skill's text, as Pi writes it, when Pi has no such skill", async (surface) => {
    const skill = `skill-heaven-runtime-${surface}`;
    const dir = join(PI_DIR, "skills", surface);
    const file = join(dir, "SKILL.md");
    const source = readFileSync(file, "utf8");
    const body = source.slice(source.indexOf("\n---\n", 4) + 5).trim();
    expect(body).toMatch(/^# /);
    const block = `<skill name="${skill}" location="${file}">\nReferences are relative to ${dir}.\n\n${body}\n</skill>`;
    // Another surface's skill being present changes nothing.
    expect(await typed(surface, " /summon x ", ["skill:other", surface])).toEqual([`${block}\n\n/summon x`]);
    expect(await typed(surface, "", [])).toEqual([block]);
  });
});

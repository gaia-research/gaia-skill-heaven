import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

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

// #371: print mode exits when the command returns, so the command must hold it until the turn ends.
describe("the plugin's Pi commands in print mode (#371)", () => {
  afterEach(() => {
    vi.useRealTimers();
    process.exitCode = undefined;
  });

  /** A host where `sendUserMessage` returns at once, as Pi's does. */
  async function host(mode: string, { ready = true } = {}) {
    const commands = new Map<string, Handler>();
    const hooks = new Map<string, () => void>();
    const state = { busy: false, sent: 0, waited: 0 };
    const { default: adapter } = await import(ADAPTER);
    adapter({
      registerTool: () => {},
      registerCommand: (name: string, spec: { handler: Handler }) => commands.set(name, spec.handler),
      getCommands: () => [],
      sendUserMessage: () => void state.sent++,
      on: (event: string, handler: () => void) => hooks.set(event, handler),
    });
    const ctx = {
      mode,
      model: ready ? {} : undefined,
      modelRegistry: { hasConfiguredAuth: () => true },
      isIdle: () => !state.busy,
      waitForIdle: async () => void state.waited++,
    };
    let done = false;
    const running = commands.get("summon")!("x", ctx).then(
      () => ((done = true), undefined),
      (error: Error) => ((done = true), error),
    );
    return { state, running, settled: () => done, startTurn: () => ((state.busy = true), hooks.get("before_agent_start")!()) };
  }

  it.each(["print", "json"])("%s: does not return before the turn starts", async (mode) => {
    vi.useFakeTimers();
    const h = await host(mode);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.settled()).toBe(false);
    h.startTurn();
    expect(await h.running).toBeUndefined();
    expect(h.state).toMatchObject({ sent: 1, waited: 1 });
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    ["a model and key", true, 60_000],
    ["no model", false, 5_000],
  ])("fails, with a non-zero exit, when no turn starts (%s)", async (_label, ready, limit) => {
    vi.useFakeTimers();
    const h = await host("print", { ready });
    await vi.advanceTimersByTimeAsync(limit - 1);
    expect(h.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await h.running)?.message).toMatch(/started no turn/);
    expect(process.exitCode).toBe(1);
  });

  it("waits on a turn that started behind another extension's slow hook", async () => {
    vi.useFakeTimers();
    const h = await host("print");
    h.state.busy = true; // Pi is busy, our hook has not run yet
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await h.running).toBeUndefined();
    expect(h.state.waited).toBe(1);
    expect(process.exitCode).toBeUndefined();
  });

  it.each(["tui", "rpc"])("%s: returns as before", async (mode) => {
    const h = await host(mode);
    expect(await h.running).toBeUndefined();
    expect(h.state).toMatchObject({ sent: 1, waited: 1 });
  });
});

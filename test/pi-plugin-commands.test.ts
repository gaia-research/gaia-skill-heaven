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
  await commands.get(surface)!(args, { isIdle: () => true, waitForIdle: async () => {} });
  expect(sent).toHaveLength(1);
  return sent[0]!;
}

describe("the plugin's Pi commands (#363)", () => {
  it.each(SURFACES)("/%s lets Pi expand the skill when Pi has it", async (surface) => {
    const skill = `skill-heaven-runtime-${surface}`;
    expect(await typed(surface, " a b ", [`skill:${skill}`])).toEqual([`/skill:${skill} a b`, { expandPromptTemplates: true, deliverAs: "steer" }]);
    expect(await typed(surface, "", [`skill:${skill}`])).toEqual([`/skill:${skill}`, { expandPromptTemplates: true, deliverAs: "steer" }]);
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
    expect(await typed(surface, " /summon x ", ["skill:other", surface])).toEqual([`${block}\n\n/summon x`, { deliverAs: "steer" }]);
    expect(await typed(surface, "", [])).toEqual([block, { deliverAs: "steer" }]);
  });
});

// #371: print mode exits when the command returns, so the command must hold it until the turn ends.
describe("the plugin's Pi commands in print mode (#371)", () => {
  afterEach(() => {
    vi.useRealTimers();
    process.exitCode = undefined;
  });

  type Message = { message: { role: string; content: unknown } };
  const NAME = "skill-heaven-runtime-summon";
  const BLOCK = `<skill name="${NAME}" location="/x/SKILL.md">\nbody\n</skill>\n\nx`;
  const user = (text: string) => ({ message: { role: "user", content: [{ type: "text", text }] } });
  const OURS = user(BLOCK);

  /** A host where `sendUserMessage` returns at once, as Pi's does. */
  async function host(mode: string, { ready = true, busy = false, compacting = false, inPreflight = (_hooks: Hooks) => {} } = {}) {
    const commands = new Map<string, Handler>();
    const registered = new Map<string, (event: never) => void>();
    const hooks: Hooks = {
      // Absent when the adapter does not listen, as Pi would skip it.
      turn: (event) => registered.get("before_agent_start")?.(event as never),
      message: (event) => registered.get("message_start")?.(event as never),
    };
    const state = { busy, sent: [] as unknown[], idle: [] as (() => void)[] };
    const { default: adapter } = await import(ADAPTER);
    adapter({
      registerTool: () => {},
      registerCommand: (name: string, spec: { handler: Handler }) => commands.set(name, spec.handler),
      getCommands: () => [],
      sendUserMessage: (_message: string, options: unknown) => {
        state.sent.push(options);
        // Pi runs other extensions' hooks, and ours, inside our call.
        void Promise.resolve().then(() => inPreflight(hooks));
      },
      on: (event: string, handler: (event: never) => void) => registered.set(event, handler),
    });
    const ctx = {
      // Pi has a signal only while the agent runs, not while it compacts.
      signal: compacting ? undefined : new AbortController().signal,
      mode,
      model: ready ? {} : undefined,
      modelRegistry: { hasConfiguredAuth: () => true },
      isIdle: () => !state.busy,
      waitForIdle: () => new Promise<void>((done) => (state.busy ? state.idle.push(done) : done())),
    };
    let done = false;
    const running = commands.get("summon")!("x", ctx).then(
      () => ((done = true), undefined),
      (error: Error) => ((done = true), error),
    );
    const settle = () => ((state.busy = false), state.idle.splice(0).forEach((resolve) => resolve()));
    return { state, hooks, running, settle, settled: () => done };
  }
  type Hooks = { turn: (event: { prompt?: string }) => void; message: (event: Message) => void };

  it.each(["print", "json"])("%s: returns only once its own turn has run", async (mode) => {
    vi.useFakeTimers();
    const h = await host(mode);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.settled()).toBe(false);
    h.state.busy = true;
    h.hooks.turn({ prompt: BLOCK });
    h.hooks.message(OURS);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.settled()).toBe(false);
    h.settle();
    expect(await h.running).toBeUndefined();
    expect(h.state.sent).toEqual([{ deliverAs: "followUp" }]);
    expect(process.exitCode).toBeUndefined();
  });

  it("waits for another extension's turn before sending", async () => {
    vi.useFakeTimers();
    const h = await host("print", { busy: true, inPreflight: (hooks) => hooks.message(OURS) });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.state.sent).toEqual([]);
    h.settle();
    expect(await h.running).toBeUndefined();
    expect(h.state.sent).toHaveLength(1);
  });

  // Each of these turns is started inside our send, by another extension's `input` hook.
  it.each([
    ["with its own text", "BACKGROUND"],
    ["that quotes our command", `Classify this: /skill:${NAME} x`],
    ["that quotes our block", `Classify this: ${BLOCK}`],
    ["about another skill with our name in it", `<skill name="${NAME}-notes" location="/y">`],
  ])("does not take a nested turn %s for its own", async (_label, text) => {
    vi.useFakeTimers();
    const h = await host("print", {
      inPreflight: (hooks) => (hooks.turn({ prompt: text }), hooks.message(user(text))),
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.settled()).toBe(false);
    h.hooks.message(OURS);
    expect(await h.running).toBeUndefined();
    expect(h.state.sent).toHaveLength(1);
  });

  it("reports failure when a hook has replaced the text, so the skill is not in it", async () => {
    vi.useFakeTimers();
    const h = await host("print", {
      inPreflight: (hooks) => (hooks.turn({ prompt: "rewritten" }), hooks.message(user("rewritten"))),
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await h.running)?.message).toMatch(/did not reach the model/);
    expect(process.exitCode).toBe(1);
  });

  it.each([
    ["a model and key", true, 60_000],
    ["no model", false, 5_000],
  ])("fails, with a non-zero exit, when its message never starts (%s)", async (_label, ready, limit) => {
    vi.useFakeTimers();
    const h = await host("print", { ready });
    await vi.advanceTimersByTimeAsync(limit - 1);
    expect(h.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await h.running)?.message).toMatch(/did not reach the model/);
    expect(process.exitCode).toBe(1);
  });

  it("goes on waiting while Pi is busy at the limit", async () => {
    vi.useFakeTimers();
    const h = await host("print");
    h.state.busy = true;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(h.settled()).toBe(false);
    h.hooks.message(OURS);
    h.settle();
    expect(await h.running).toBeUndefined();
  });

  it.each(["tui", "rpc"])("%s: waits out a compaction before sending", async (mode) => {
    const h = await host(mode, { busy: true, compacting: true });
    await new Promise((done) => setTimeout(done, 10));
    expect(h.state.sent).toEqual([]);
    h.settle();
    expect(await h.running).toBeUndefined();
    expect(h.state.sent).toEqual([{ deliverAs: "steer" }]);
  });

  it.each(["tui", "rpc"])("%s: queues behind a running turn, and does not wait for a start", async (mode) => {
    const h = await host(mode);
    expect(await h.running).toBeUndefined();
    expect(h.state.sent).toEqual([{ deliverAs: "steer" }]);
  });
});

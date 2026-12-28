import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { AUTHORITY_PHRASES } from "../plugins/skill-heaven/scripts/render-ladder.mjs";
import { RUNGS, RUNG_BAND } from "../packages/site/src/product.js";

// #329 — the front page is one fall through the seven readings. Vitest runs in node
// here, so the picture is covered by its pure parts (timing, glass, footage, scenes)
// and by static source checks for the contracts that are easy to erode: one line of
// seven rungs, last input wins, at most one impact frame a second, no scene library,
// no unapproved art in the repository, and the previous poster kept whole.

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(REPO, "packages", "site");
const FRONT = join(SITE, "src", "front");
const site = (rel: string) => readFileSync(join(SITE, rel), "utf8");
const code = (rel: string) => site(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const load = async <T>(rel: string): Promise<T> => (await import(/* @vite-ignore */ join(FRONT, rel))) as T;

type Rung = (typeof RUNGS)[number]["id"];
type Surface = "zero" | "heaven" | "hell" | "ultra";

type Run = {
  surface: Surface;
  rung: Rung;
  time: number;
  turn: { soft: boolean; struck: number } | null;
  resize(w: number, h: number, dpr: number): void;
  go(s: Surface, r: Rung, how?: "cut" | "shot" | "instant"): void;
  advance(dt: number): void;
  addLoop(s: Surface, data: object, rest?: object): void;
  dispose(): void;
  readonly running: boolean;
  shot: unknown;
  view: { x: number; y: number; h: number };
  word: { text: string; shown: number };
  back: { slip: number; low: number };
  start(): void;
  hush(on: boolean): void;
  pose(): void;
  draw(): void;
  frame(view: object, now?: boolean): void;
  tide(share: number, free?: number, scene?: number): void;
};
const stage = await load<{
  CUT: Record<string, number>;
  Stage: new (canvas: object, events: object, tier?: string) => Run;
  parted(since: number, mode?: number): number;
  STREAK: { across: number; gone: number };
  reach(cut: readonly number[], mode: number, aspect: number): number;
  filmFrame(k: number, t: { wind: number; tail: number }, film: { contact: number; dir: 1 | -1; rate: number; span: readonly [number, number] }): number;
}>("stage/stage.ts");
const glass = await load<{
  MAX_SHARDS: number;
  SHARDS_AT: Record<Rung, number>;
  Glass: new () => {
    data: Float32Array;
    shards: unknown[];
    go(s: Surface, r: Rung): void;
    settle(s: object): void;
    step(dt: number, s: object): void;
  };
  FLOATS: number;
  VERTEX_FLOATS: number;
  shardMesh(seed: number): Float32Array;
}>("stage/glass.ts");
const reel = await load<{
  parseReel(b: ArrayBuffer): { samples: Uint8Array[]; n: number; split: number; matte: number[] };
  groupsWanted(frame: number, dir: 1 | -1, head: { n: number; gop: number }, soon?: number): number[];
  Reel: new (gl: object, data: object) => { dead: boolean; seek(frame: number, dir?: 1 | -1, soon?: number): unknown };
}>("stage/reel.ts");
type V3 = readonly [number, number, number];
type Cam = { p: V3; q: readonly [number, number, number, number]; s: number; x: number; y: number };
const space = await load<{
  STAGE: { distance: number; half: number; eye: Record<Surface, number> };
  restCamera(box: readonly number[], eye: number, at?: readonly number[], sway?: V3): Cam;
  project(c: Cam, p: V3): V3;
  lineOf(c: Cam, normal: V3, through: V3): [number, number, number];
  openLens(fov: number, aspect: number): { s: number };
}>("stage/space.ts");
const take = await load<{
  Take: new (f: object) => {
    length: number;
    camera(t: number, aspect: number): Cam;
    drawing(t: number): number;
    card(t: number): { at: V3; u: V3; v: V3 };
    blade(side: "R" | "L", t: number): { hilt: V3; tip: V3 } | null;
    world(t: number): { surface: Surface; before: Surface };
  };
  GlassTrack: new (b: ArrayBuffer) => { count: number; read(i: number, t: number, out: Float32Array, o?: number, round?: boolean): void; tint(i: number, t: number): number };
  openTrack(b: ArrayBuffer): Promise<ArrayBuffer>;
  edit(...c: object[]): { length: number };
  playhead(e: object, t: number): { of: string; at: number; take: number; done: boolean };
  reaches(e: object, moment: number): number;
  restFrame(t: number, fps: number, frames: number, blinks?: readonly (readonly [number, number, number])[]): number;
}>("stage/take.ts");
const scenes = await load<{
  SCENES: { id: string; rungs: Rung[] }[];
  readingAt(scene: number, through: number): Rung;
  depthOf(r: Rung): { scene: string; through: number };
  viewFor(scene: string, surface: Surface, aspect: number): { word?: string; h: number; x: number; y: number; eyes?: boolean; wordW?: number };
  artworkFor(still: object, surface: Surface, aspect: number): { h: number; x: number; y: number; scrim?: number; scrimTop?: number; shade?: number };
}>("scenes.ts");
const pack = await load<{
  tally(sizes: readonly number[], tell: (p: { have: number; total: number }) => void): (i: number, got: number) => void;
  either(a: AbortSignal, b: AbortSignal): AbortSignal;
}>("pack.ts");

describe("the line", () => {
  it("is drawn from the product's seven rungs, as radio buttons, never as a slider", () => {
    const line = code("src/front/EntropyLine.tsx");
    expect(line).toContain('role="radiogroup"');
    expect(line).toContain("RUNGS.map(");
    expect(line).not.toMatch(/type="range"|slider/i);
    expect(line).toMatch(/ArrowRight[^]*ArrowLeft/);
  });

  it("passes every rung on the way down, and every rung can be found again", () => {
    const seen = scenes.SCENES.flatMap((s) => s.rungs);
    for (const r of RUNGS) expect(seen, r.id).toContain(r.id);
    for (const r of RUNGS) {
      const { scene, through } = scenes.depthOf(r.id);
      const i = scenes.SCENES.findIndex((s) => s.id === scene);
      expect(scenes.readingAt(i, through), r.id).toBe(r.id);
    }
  });

  it("puts more glass in the air the further the line reaches, and none at zero", () => {
    const { SHARDS_AT, MAX_SHARDS } = glass;
    expect(SHARDS_AT.zero).toBe(0);
    const climb: Rung[] = ["low", "med", "high", "xhigh", "max"];
    climb.reduce((a, b) => (expect(SHARDS_AT[b]).toBeGreaterThan(SHARDS_AT[a]), b));
    for (const r of RUNGS) expect(SHARDS_AT[r.id]).toBeLessThanOrEqual(MAX_SHARDS);
  });

  it("names a state on the cover and frames her on every shape of screen", () => {
    for (const s of ["zero", "heaven", "hell", "ultra"] as Surface[]) {
      for (const aspect of [0.46, 0.75, 1.33, 1.78, 2.4]) {
        const v = scenes.viewFor("cover", s, aspect);
        expect(v.word).toBe(`Skill ${s.toUpperCase()}`);
        expect(v.h).toBeGreaterThan(0.5);
      }
    }
  });

  it("never shows two scenes in the same frame: whoever falls past them sees a new picture every time", () => {
    for (const aspect of [16 / 9, 9 / 19.5]) {
      const seen = scenes.SCENES.map((s) => {
        const surface = RUNG_BAND[s.rungs[0]!] as Surface;
        return { id: s.id, surface, v: scenes.viewFor(s.id, surface, aspect) };
      });
      for (const a of seen) {
        for (const b of seen) {
          if (a.id >= b.id || a.surface !== b.surface) continue;
          const other = !!a.v.eyes !== !!b.v.eyes || Math.abs(a.v.h - b.v.h) > 0.05 || Math.hypot(a.v.x - b.v.x, a.v.y - b.v.y) > 0.05;
          expect(other, `${a.id} and ${b.id} at ${aspect.toFixed(2)}`).toBe(true);
        }
      }
      // a word that names something is seen whole
      for (const s of seen) if (s.v.word) expect(s.v.wordW ?? 1, s.id).toBeLessThanOrEqual(0.98);
    }
  });

  it("never leaves a phone half empty: she stands above a text or below it, and changes place only once on the way", async () => {
    const { ground } = await load<{ ground(share: number, free: number, under?: boolean): { open: number; low: number; end: number; under: boolean } }>("stage/math.ts");
    const dock = 0.14;
    for (let tall = 0.25; tall <= 2; tall += 0.05) {
      let under = false;
      let changes = 0;
      for (let share = 0.2; share <= 1 + tall; share += 0.005) {
        const free = share - tall;
        const g = ground(share, free, under);
        if (g.under !== under) changes += 1;
        under = g.under;
        // the last line never stands on the picture
        expect(g.end, `the dark under a text of ${tall.toFixed(2)} screens`).toBeCloseTo(g.under ? Math.min(1, free) : 0, 6);
        // the dark below the last line, down to the line of the page, and how much of her is seen above or below the text
        const dark = Math.max(0, Math.min(1, free) - dock) * (1 - g.open);
        const seen = g.under ? Math.max(0, Math.min(1, free) - dock) * g.open : Math.max(0, 1 - share);
        const at = `a text of ${tall.toFixed(2)} screens, begun at ${share.toFixed(3)}`;
        expect(dark, at).toBeLessThan(0.36);
        if (dark > 0.16) expect(seen, at).toBeGreaterThan(0.1);
      }
      expect(changes, `a text of ${tall.toFixed(2)} screens`).toBeLessThanOrEqual(1);
    }
  });

  it("shows the whole painting in the artwork view, in the middle and without a ground for type", () => {
    const some = [
      { rect: { x: 0, y: 0, w: 1, h: 1 } },
      { rect: { x: 0.025, y: 0.025, w: 0.95, h: 0.95 }, camera: { zoom: 1.05, at: [0.5, 0.5] } },
      { rect: { x: 0.14, y: 0.06, w: 0.72, h: 0.8 } },
      { rect: { x: 0.22, y: 0.28, w: 0.61, h: 0.61 }, camera: { zoom: 1.15, at: [0.52, 0.62] } },
    ];
    for (const still of some) for (const aspect of [0.45, 0.56, 0.75, 1.33, 1.6, 2.2]) {
      const v = scenes.artworkFor(still, "heaven", aspect);
      const { zoom, at } = still.camera ?? { zoom: 1, at: [0.5, 0.5] };
      // the same arithmetic as the stage: a point of her stage in shares of the picture
      const size = v.h * zoom;
      const px = (q: number) => v.x + ((q - at[0]!) * 0.75 * size) / aspect;
      const py = (q: number) => v.y + (q - at[1]!) * size;
      const { x, y, w, h } = still.rect;
      const box = [px(x), py(y), px(x + w), py(y + h)] as const;
      for (const q of box) { expect(q).toBeGreaterThanOrEqual(0.005); expect(q).toBeLessThanOrEqual(0.995); }
      expect(box[0] + box[2]).toBeCloseTo(1, 6);
      expect(box[1] + box[3]).toBeCloseTo(1, 6);
      expect(Math.max(box[2] - box[0], box[3] - box[1])).toBeGreaterThan(0.94);
      expect([v.scrim, v.shade, v.scrimTop]).toEqual([undefined, undefined, undefined]);
    }
  });

  it("keeps the open hand of the summon scene at one place of the picture, whatever its shape", () => {
    const at = (aspect: number) => {
      const v = scenes.viewFor("summon", "heaven", aspect);
      // the hand is at 0.846 of her stage; the lens of the state enlarges it by 1.0526
      return v.x + (0.346 * 0.75 * v.h * 1.0526) / aspect;
    };
    for (const aspect of [1.33, 1.6, 1.78, 2.16, 2.37]) expect(at(aspect), `wide ${aspect}`).toBeCloseTo(0.846, 2);
    for (const aspect of [0.43, 0.46, 0.56, 0.75]) {
      expect(at(aspect), `tall ${aspect}`).toBeGreaterThan(0.6);
      expect(at(aspect), `tall ${aspect}`).toBeLessThan(0.74);
    }
  });

  it("shows the painted sword only with her pictures, and draws it in code without them", () => {
    const line = code("src/front/EntropyLine.tsx");
    expect(line).toMatch(/import\.meta\.glob[^\n]+pack-v6\/line/);
    expect(line).toMatch(/PAINTED \? \(/);
    expect(line).toMatch(/<DrawnSword at=\{at\}/);
  });
});

describe("the cut", () => {
  it("opens without ever going back, and ends exactly at the edge of the picture", () => {
    for (const mode of [1, 2, 3]) {
      let last = -1;
      for (let t = 0; t <= 1.2; t += 0.01) {
        const p = stage.parted(t, mode);
        expect(p).toBeGreaterThanOrEqual(last);
        last = p;
      }
      expect(last).toBe(1);
    }
    // the furthest corner from a level cut through the middle is one half-height away
    expect(stage.reach([0, 0, 0], 1, 1.6)).toBeCloseTo(1.02, 5);
    expect(stage.reach([0, 0, Math.PI / 2], 1, 1.6)).toBeCloseTo(1.62, 5);
  });

  it("is a quick draw: the streak is seen after the inked frame, and every state is whole well within a second", () => {
    expect(stage.STREAK.across).toBeLessThan(0.1);
    expect(stage.STREAK.gone).toBeGreaterThan(0.2);
    // two panes lock over her in under half a second, on their way in from the first picture on
    expect(stage.parted(0.02, 2)).toBeGreaterThan(0.2);
    expect(stage.parted(0.4, 2)).toBe(1);
    expect(stage.parted(0.45, 1)).toBeGreaterThan(0.85);
    // what a visitor waits: breath, inked frame, and the state is there
    expect(stage.CUT.wind + stage.CUT.impact + stage.CUT.shut).toBeLessThan(0.6);
  });

  // The stage itself, on a graphics context that accepts everything and paints nothing.
  const gl: object = new Proxy({}, {
    get: (_, k) => {
      const name = String(k);
      if (/^[A-Z0-9_]+$/.test(name)) return 1;
      if (name === "isContextLost") return () => false;
      return () => (/^(create|get)/.test(name) ? {} : undefined);
    },
  });
  const nothing = () => undefined;
  const canvas = () => ({ width: 0, height: 0, style: {}, getContext: () => gl, addEventListener: nothing, removeEventListener: nothing });
  /** Asks for `order` over and over, every `every` seconds, and notes each blow. */
  const hammer = (order: readonly [Surface, Rung][], every: number, seconds: number) => {
    const blows: { at: number; to: Surface; soft: boolean }[] = [];
    const s: Run = new stage.Stage(canvas(), { onStrike: (to: Surface) => blows.push({ at: s.time, to, soft: !!s.turn?.soft }) });
    s.resize(320, 200, 1);
    s.go("heaven", "low", "instant");
    blows.length = 0;
    let asked = 0;
    for (let i = 0; i < seconds * 60; i++) {
      if (i / 60 >= asked * every) {
        const [to, rung] = order[asked++ % order.length]!;
        s.go(to, rung);
      }
      s.advance(1 / 60);
    }
    return { s, blows };
  };

  it("keeps the picture calm, however fast the input: one impact frame a second, and no change of light within 0.6 s", () => {
    expect(stage.CUT.impact).toBe(0.046);
    const back: [Surface, Rung][] = [["hell", "high"], ["heaven", "low"]];
    for (const order of [back, [["hell", "max"], ["zero", "zero"]] as typeof back, [["zero", "zero"], ["heaven", "low"]] as typeof back, [["hell", "high"], ["ultra", "ultra"], ["zero", "zero"], ["heaven", "med"]] as typeof back]) {
      for (const every of [0.02, 0.05, 0.1, 0.17, 0.25, 0.33, 0.4, 0.5, 0.7]) {
        const { blows } = hammer(order, every, 8);
        // asked faster than she winds up, the same blow only turns; the rest of the time she keeps cutting
        if (every > 0.12) expect(blows.length, `every ${every}`).toBeGreaterThan(5);
        const hard = blows.filter((b) => !b.soft).map((b) => b.at);
        hard.forEach((t, i) => i && expect(t - hard[i - 1]!, `impact frames, every ${every}`).toBeGreaterThanOrEqual(1));
        // she changes her place in the picture with each: three times a second at the very most, also between two dark worlds
        blows.forEach((b, i) => i > 2 && expect(b.at - blows[i - 3]!.at, `blows, every ${every}`).toBeGreaterThan(1));
        let light: Surface = "heaven";
        let last = -9;
        for (const b of blows) {
          if ((b.to === "hell") !== (light === "hell")) {
            expect(b.at - last, `dark and light, every ${every}`).toBeGreaterThanOrEqual(0.6 - 1e-6);
            last = b.at;
          }
          light = b.to;
        }
      }
    }
  });

  it("always ends on the last request, wherever it comes in", () => {
    const all: [Surface, Rung][] = [["zero", "zero"], ["hell", "max"], ["heaven", "low"], ["ultra", "ultra"], ["heaven", "med"], ["hell", "high"]];
    for (const gap of [0.01, 0.045, 0.11, 0.13, 0.19, 0.21, 0.4, 0.63]) {
      for (const last of all) {
        const { s } = hammer([...all, last], gap, gap * (all.length + 0.5));
        s.go(...last);
        for (let i = 0; i < 180; i++) s.advance(1 / 60);
        expect([s.surface, s.rung], `${last} after ${gap} s`).toEqual([...last]);
      }
    }
  });

  it("with less motion draws one finished picture per change, and never runs by itself", () => {
    const frames: unknown[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: unknown) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", nothing);
    try {
      const s: Run = new stage.Stage(canvas(), {});
      let drawn = 0;
      s.draw = () => void (drawn += 1);
      s.resize(390, 844, 1);
      s.hush(true);
      s.start();
      expect(s.running).toBe(false);
      s.frame({ x: 0.3, y: 0.4, h: 0.8, word: "ULTRA", scrim: 0.12 });
      s.go("ultra", "ultra");
      s.tide(1.2, 0.5, 4);
      s.pose();
      // nothing is left on its way: state, frame, word and the place below the text are already the final ones
      expect([s.surface, s.rung, s.turn, s.shot]).toEqual(["ultra", "ultra", null, null]);
      expect([s.view.x, s.view.y, s.view.h, s.word.text, s.word.shown]).toEqual([0.3, 0.4, 0.8, "ULTRA", 1]);
      expect([s.back.slip, s.back.low]).toEqual([0, 0.5]);
      expect(drawn).toBe(1);
      expect(frames).toEqual([]);
      // and a stage that runs is left alone
      s.hush(false);
      s.pose();
      expect(drawn).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("travels filmed moves both ways and lands on the contact frame", () => {
    const t = { wind: 0.44, tail: 1 };
    for (const dir of [1, -1] as const) {
      const film = { contact: 30, dir, rate: 0, span: [0, 72] as const };
      const at = (k: number) => stage.filmFrame(k, t, film);
      expect(at(0)).toBe(dir > 0 ? 0 : 72);
      expect(at(t.wind)).toBeCloseTo(30, 5);
      expect(at(5)).toBe(dir > 0 ? 72 : 0);
      for (let k = 0.02; k < 1.6; k += 0.02) expect((at(k) - at(k - 0.02)) * dir).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it("uses only the live part of a move in the opening, at an even speed", () => {
    const film = { contact: 30, dir: 1 as const, rate: 1, span: [8, 58] as const };
    const t = { wind: 22 / 24, tail: 28 / 24 + stage.CUT.filmHold };
    const at = (k: number) => stage.filmFrame(k, t, film);
    expect(at(0)).toBeCloseTo(8, 5);
    expect(at(t.wind / 2)).toBeCloseTo(19, 5);
    expect(at(t.wind)).toBeCloseTo(30, 5);
    expect(at(t.wind + stage.CUT.filmHold)).toBeCloseTo(30, 5);
    expect(at(t.wind + t.tail)).toBeCloseTo(58, 5);
  });
});

describe("the glass", () => {
  it("builds closed crystals with a normal on every corner", () => {
    const m = glass.shardMesh(3);
    expect(m.length % (glass.VERTEX_FLOATS * 3)).toBe(0);
    for (let i = 0; i < m.length; i += glass.VERTEX_FLOATS) {
      expect(Math.hypot(m[i + 3]!, m[i + 4]!, m[i + 5]!)).toBeCloseTo(1, 4);
    }
  });

  it("never jumps when a visitor changes their mind mid-air", () => {
    const g = new glass.Glass();
    const camera = space.restCamera([0.38, -0.24, 1.065, 1.42], 1.15);
    const scene = { t: 0, aspect: 1.6, focus: [0.2, 0.1] as const, camera };
    g.go("heaven", "med");
    g.settle(scene);
    const order: [Surface, Rung][] = [["hell", "max"], ["ultra", "ultra"], ["heaven", "low"], ["zero", "zero"], ["hell", "high"]];
    let before = g.data.slice();
    let t = 0;
    for (const [s, r] of order) {
      g.go(s, r);
      for (let i = 0; i < 9; i++) {
        t += 1 / 60;
        g.step(1 / 60, { ...scene, t });
        for (let k = 0; k < g.shards.length; k++) {
          const o = k * glass.FLOATS;
          const size = Math.max(before[o + 8]!, g.data[o + 8]!);
          const at = space.project(camera, [before[o]!, before[o + 1]!, before[o + 2]!]);
          // Hell sends its shards outward for good: one that has left the picture may start again at the middle
          const gone = Math.abs(at[0]) > scene.aspect + size * 2 || Math.abs(at[1]) > 1 + size * 2;
          if (size < 0.02 || gone) continue;
          const moved = Math.hypot(g.data[o]! - before[o]!, g.data[o + 1]! - before[o + 1]!, g.data[o + 2]! - before[o + 2]!);
          expect(moved, `shard ${k} towards ${s}`).toBeLessThan(0.5);
        }
        before = g.data.slice();
      }
    }
  });
});

// The long take: one camera in one room. What must never drift is geometry: the shot ends exactly in the
// framing of the page, and everything in it can be asked for at any moment.
describe("the long take", () => {
  const E = 1.15;
  const D = 3.704;
  const level = (x: number, y: number, z: number) => [x, y, z, 0, 0, 0, 1, 30];
  const file = {
    hz: 10, fps: 5, length: 1,
    camera: Array.from({ length: 11 }, (_, i) => level(i * 0.1 - 1, E, D)),
    hips: Array.from({ length: 11 }, () => [0, 1, 0]),
    blades: { R: Array.from({ length: 11 }, (_, i) => (i < 4 ? null : [0, 1, 0, 1, 1, 0])) },
    window: Array.from({ length: 6 }, () => [0, 0, 0.2, 0.27]),
    events: [{ t: 0.3, kind: "hell", planes: [[0, 1, 0, 1.15]] }, { t: 0.7, kind: "heaven", planes: [[0, 0, 1, 0]] }],
    stations: { heaven: { t: 1, stage: [0, 0, 0, 0] } },
  };

  it("sees her stage through the camera of a rest exactly where the page frames it", () => {
    for (const box of [[0.38, -0.24, 1.065, 1.42], [0, 0.1, 0.6, 0.8]]) {
      const c = space.restCamera(box, E);
      const top = space.project(c, [0, E + D * space.STAGE.half, 0]);
      expect(top[0]).toBeCloseTo(box[0]!, 6);
      expect(top[1]).toBeCloseTo(box[1]! + box[3]!, 6);
      // walking round her moves what is near and far, and leaves her where she is
      const walked = space.project(space.restCamera(box, E, [0, 0, 0, 0], [0.1, 0.05, 0.02]), [0, E, 0]);
      expect(walked[0]).toBeCloseTo(box[0]!, 6);
      expect(walked[1]).toBeCloseTo(box[1]!, 6);
    }
  });

  it("opens the lens on a narrow screen, so that she stays in the picture", () => {
    expect(space.openLens(30, 0.46).s).toBeLessThan(space.openLens(30, 1.78).s);
  });

  it("reads a level cut as a level line, tilted only by the roll of the camera", () => {
    const flat = space.lineOf({ p: [0, 1.15, 3], q: [0, 0, 0, 1], s: 3.7, x: 0, y: 0 }, [0, 1, 0], [0, 1.15, 0]);
    expect(flat[2]).toBeCloseTo(0, 6);
    const r = 0.2;
    const rolled = space.lineOf({ p: [0, 1.15, 3], q: [0, 0, Math.sin(r / 2), Math.cos(r / 2)], s: 3.7, x: 0, y: 0 }, [0, 1, 0], [0, 1.15, 0]);
    expect(rolled[2]).toBeCloseTo(-r, 6);
  });

  it("stands her drawing at her own distance and holds it there until the next one", () => {
    const t = new take.Take(file);
    expect(t.drawing(0.39)).toBe(1);
    const card = t.card(0.2);
    // straight ahead of where the camera stood at that drawing, as far away as she is
    expect(card.at[0]).toBeCloseTo(-0.8, 5);
    expect(card.at[2]).toBeCloseTo(0, 5);
    expect(card.u[0]).toBeCloseTo(0.2 * D, 5);
    expect(t.blade("R", 0.1)).toBeNull();
    expect(t.blade("R", 0.8)?.tip[0]).toBe(1);
    expect(t.world(0.5)).toMatchObject({ surface: "hell", before: "zero" });
    expect(t.world(0.9)).toMatchObject({ surface: "heaven", before: "hell" });
  });

  it("stops the world for a close-up and goes on where it left off", () => {
    const e = take.edit({ of: "take", from: 0, to: 0.5 }, { of: "ultra", from: 0, to: 1.2 }, { of: "take", from: 0.6, to: 1, rate: 2 });
    expect(e.length).toBeCloseTo(1.9, 6);
    expect(take.playhead(e, 0.4)).toMatchObject({ of: "take", take: 0.4 });
    expect(take.playhead(e, 1)).toMatchObject({ of: "ultra", at: 0.5, take: 0.5 });
    expect(take.playhead(e, 1.8).take).toBeCloseTo(0.8, 6);
    expect(take.playhead(e, 5).done).toBe(true);
    expect(take.reaches(e, 0.7)).toBeCloseTo(1.75, 6);
    expect(take.reaches(e, 0.55)).toBe(-1);
    const first = take.edit({ of: "heaven", from: 0, to: 1 }, { of: "take", from: 6.9, to: 8 });
    expect(take.playhead(first, 0.4).take).toBe(6.9);
  });

  it("lets her blink now and then at rest, never by the clock, and never leaves the loop", () => {
    const blinks = [[20, 97, 7], [66, 104, 7]] as const;
    const shut: number[] = [];
    for (let n = 0; n < 97 * 40; n++) {
      const f = take.restFrame((n + 0.5) / 24, 24, 97, blinks);
      expect(f).toBeLessThan(111);
      if (f < 97) expect(f).toBe(n % 97);
      else {
        const at = n % 97 >= 66 ? 66 : 20;
        expect(f).toBe((at === 66 ? 104 : 97) + (n % 97) - at);
        if (f === 97 || f === 104) shut.push(n);
      }
    }
    // 80 chances: some are taken, some are not, and the pauses differ
    expect(shut.length).toBeGreaterThan(24);
    expect(shut.length).toBeLessThan(64);
    expect(new Set(shut.map((n, i) => n - (shut[i - 1] ?? 0))).size).toBeGreaterThan(3);
    expect(take.restFrame(5, 24, 97)).toBe(120 % 97);
  });

  it("opens a packed glass track to the very numbers that were packed", async () => {
    const steps = 4;
    const head = new TextEncoder().encode(JSON.stringify({ hz: 2, steps, pieces: [{ shape: 0, seed: 0.5, group: "wing", tint: 0 }, { shape: 1, seed: 0.1, group: "crowd2", tint: 1 }], scale: [10, 2], turns: { crowd: [0.5, 1] } }));
    const at = (p: number, s: number, c: number) => (c === 6 ? 32767 : c > 2 && c < 6 ? 0 : (p * 700 + s * 311 + c * 97) % 5000 - 900);
    const plain = new DataView(new ArrayBuffer(8 + head.length + 2 * steps * 9 * 2));
    plain.setUint32(0, 0x31534c47, true);
    plain.setUint32(4, head.length, true);
    new Uint8Array(plain.buffer).set(head, 8);
    const low: number[] = [];
    const high: number[] = [];
    for (let c = 0; c < 9; c++) for (let p = 0; p < 2; p++) for (let s = 0; s < steps; s++) {
      plain.setInt16(8 + head.length + ((p * steps + s) * 9 + c) * 2, at(p, s, c), true);
      const d = (at(p, s, c) - (s ? at(p, s - 1, c) : 0)) & 0xffff;
      low.push(d & 255);
      high.push(d >> 8);
    }
    const body = new Uint8Array(await new Response(new Blob([new Uint8Array([...low, ...high])]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const packed = new Uint8Array(8 + head.length + body.length);
    packed.set(new TextEncoder().encode("GLZ1"));
    new DataView(packed.buffer).setUint32(4, head.length, true);
    packed.set(head, 8);
    packed.set(body, 8 + head.length);
    expect(new Uint8Array(await take.openTrack(packed.buffer))).toEqual(new Uint8Array(plain.buffer));
    const track = new take.GlassTrack(plain.buffer as ArrayBuffer);
    const out = new Float32Array(9);
    track.read(1, 0.5, out);
    expect(out[0]).toBeCloseTo((at(1, 1, 0) / 32767) * 10, 5);
    // black glass turns clear when its group is freed
    expect(track.tint(1, 0)).toBe(1);
    expect(track.tint(1, 1)).toBe(0);
    expect(() => new take.GlassTrack(new ArrayBuffer(32))).toThrow();
  });
});

describe("the footage", () => {
  const wrap = (head: object, body: number) => {
    const text = new TextEncoder().encode(JSON.stringify(head));
    const out = new Uint8Array(8 + text.length + body);
    out.set(new TextEncoder().encode("FPK1"));
    new DataView(out.buffer).setUint32(4, text.length, true);
    out.set(text, 8);
    return out.buffer;
  };

  it("reads what the packer writes and refuses anything else", () => {
    const head = { codec: "avc1.640028", w: 8, h: 12, fps: 24, n: 3, gop: 5, desc: null, sizes: [5, 2, 3], split: 0.666667, matte: [0.5, 0.333333] };
    const r = reel.parseReel(wrap(head, 10));
    expect(r.samples.map((s) => s.byteLength)).toEqual([5, 2, 3]);
    expect(r.split).toBeCloseTo(2 / 3, 5);
    expect(() => reel.parseReel(wrap(head, 9))).toThrow();
    expect(() => reel.parseReel(new ArrayBuffer(64))).toThrow();
  });

  it("decodes the group under the playhead first, then ahead in the direction of travel", () => {
    const head = { n: 73, gop: 5 };
    expect(reel.groupsWanted(12, 1, head)).toEqual([2, 3]);
    expect(reel.groupsWanted(12, -1, head)).toEqual([2, 1]);
    expect(reel.groupsWanted(72, 1, head)).toEqual([14]);
    // the end of a loop, and a blink, lead to another place in the file
    expect(reel.groupsWanted(72, 1, head, 0)).toEqual([14, 0]);
    expect(reel.groupsWanted(18, 1, head, 61)).toEqual([3, 12, 4]);
  });

  it("stops asking a browser that refuses the codec after all", () => {
    let opened = 0;
    const errors: (() => void)[] = [];
    const g = globalThis as { VideoDecoder?: unknown; EncodedVideoChunk?: unknown };
    g.EncodedVideoChunk = class {};
    g.VideoDecoder = class {
      state = "unconfigured";
      decodeQueueSize = 0;
      constructor({ error }: { error: () => void }) {
        opened++;
        errors.push(() => {
          this.state = "closed";
          error();
        });
      }
      configure() { this.state = "configured"; }
      decode() { this.decodeQueueSize++; }
      flush() { return new Promise(() => undefined); }
      close() { this.state = "closed"; }
    };
    try {
      const r = new reel.Reel({}, { codec: "avc1.640028", w: 8, h: 8, fps: 24, n: 20, gop: 5, desc: null, samples: Array.from({ length: 20 }, () => new Uint8Array(1)) });
      for (let i = 0; i < 60 && !r.dead; i++) {
        r.seek(i % 20);
        errors.pop()?.();
      }
      expect(r.dead).toBe(true);
      expect(opened).toBeLessThanOrEqual(3);
    } finally {
      delete g.VideoDecoder;
      delete g.EncodedVideoChunk;
    }
  });

  it("measures progress against sizes that are true", async () => {
    const said: { have: number; total: number }[] = [];
    const add = pack.tally([100, 50], (p) => said.push(p));
    add(0, 80);
    expect(said.at(-1)).toEqual({ have: 80, total: 150 });
    add(1, 9999);
    expect(said.at(-1)).toEqual({ have: 130, total: 150 });
    const declared = [...site("src/front/packV5.ts").matchAll(/src: (\w+),\s+bytes: (\d+)/g)];
    expect(declared).toHaveLength(4);
    for (const [, name, bytes] of declared) {
      expect(statSync(join(SITE, "src/assets/lucy/v5/delivery", `lucy-${name}.webp`)).size, name).toBe(Number(bytes));
    }
  });
});

// #455: Zero's washed black and white was lost once in a rebuild of the front page
describe("Zero is washed", () => {
  const WASH = "grayscale(1) brightness(1.55) contrast(1.06)";
  const channels = (rgb: readonly number[]) => rgb.map((c) => Math.round(c * 255));
  const chroma = (rgb: readonly number[]) => Math.max(...channels(rgb)) - Math.min(...channels(rgb));

  it("on the stage: her picture washed, charcoal under her, no coloured light, and only here", async () => {
    const { WORLDS } = await load<{ WORLDS: Record<Surface, { wash: number; ground: number[]; key: number[]; word: number[]; wordDeep: number[]; glass: number[][] }> }>("stage/worlds.ts");
    expect(Object.entries(WORLDS).filter(([, w]) => w.wash).map(([id]) => id)).toEqual(["zero"]);
    const zero = WORLDS.zero;
    expect(channels(zero.ground)).toEqual([0x1b, 0x1a, 0x1c]);
    for (const tone of [zero.ground, zero.key, zero.word, zero.wordDeep, ...zero.glass]) expect(chroma(tone)).toBeLessThanOrEqual(10);
    // the three steps of the CSS filter, in its order
    expect(code("src/front/stage/glsl.ts")).toMatch(/dot\(o\.rgb \/ o\.a, vec3\(\.2126, \.7152, \.0722\)\) \* 1\.55\);\s*o\.rgb = vec3\(clamp\(\(g - \.5\) \* 1\.06 \+ \.5/);
    // no glass behind her, so no wings
    const { default: pack } = await load<{ default: { wings?: Partial<Record<Surface, unknown>> } }>("pack-v6/index.ts");
    expect(pack.wings?.zero).toBeUndefined();
  });

  it("in the page: charcoal, bone and the muted accent, her sword washed with her, and the same filter without 3D", () => {
    const css = site("src/front/front.css");
    expect(css).toMatch(/\.fall\[data-world='zero'\] \{ --ground: #1b1a1c; --ink: #eeebe6;[^}]*--accent: #8b8890; \}/);
    expect(css).toMatch(/\.fall\[data-world='zero'\] :is\(\.line__sword, \.drawn__sword\) \{ filter: grayscale\(1\); \}/);
    const page = code("src/front/Front.tsx");
    expect(page).toContain(`const ZERO_WASH = '${WASH}'`);
    expect(page).toContain("world === 'zero' ? ZERO_WASH");
  });

  it("is washed on the pages behind too", () => {
    expect(site("src/site/site.css")).toContain("html:has(.sx[data-world='zero']) { background: #1b1a1c; }");
    expect(site("src/pages/sword.css")).toContain(".sx [data-world='zero'] .line__sword { filter: grayscale(1); }");
  });
});

// #456: Ultra v7 arrives with crossed blades. All of it is a function of the seconds since the blow.
describe("Ultra's entrance", async () => {
  type P = readonly [number, number];
  type Limb = Record<"shoulder" | "elbow" | "wrist" | "guard" | "point", P>;
  type Three = readonly [number, number, number];
  const crown = await load<{
    CROWN: { crossed: Three; calm: number; back: readonly [number, number] };
    arms(s: number, now: number, wind?: number): { right: Three; left: Three };
    carried(p: P, limb: Limb, bend: Three, side: 1 | -1, shape: number): P;
    crossing(right: Limb, left: Limb, shape: number): P;
    dolly(s: number): { zoom: number; tilt: number };
    burn(s: number, now: number, pass: number, wind?: number): { level: number; front: number; power: number; halo: number };
    unfolded(s: number, far: number): number;
  }>("stage/crown.ts");
  const { default: pack } = await load<{ default: { stills: Record<Surface, { limbs?: { right: Limb; left: Limb }; aura?: { top: number }; rect: { w: number; h: number } }> } }>("pack-v6/index.ts");
  const { limbs, aura, rect } = pack.stills.ultra;
  const shape = (rect.w * 0.75) / rect.h;
  const long = (a: P, b: P) => Math.hypot((a[0] - b[0]) * shape, a[1] - b[1]);

  it("belongs to Ultra alone", () => {
    for (const s of ["zero", "heaven", "hell"] as Surface[]) expect([pack.stills[s].limbs, pack.stills[s].aura]).toEqual([undefined, undefined]);
  });

  it("turns joints and never stretches a bone or a blade", () => {
    for (const [limb, side] of [[limbs!.right, 1], [limbs!.left, -1]] as const) {
      for (const s of [0, 0.15, 0.2, 0.3, 0.5, 1, 9]) {
        const bend = crown.arms(s, s)[side === 1 ? "right" : "left"];
        const elbow = crown.carried(limb.elbow, limb, [bend[0], 0, 0], side, shape);
        const wrist = crown.carried(limb.wrist, limb, [bend[0], bend[1], 0], side, shape);
        const [guard, point] = [limb.guard, limb.point].map((p) => crown.carried(p, limb, bend, side, shape)) as [P, P];
        expect(long(limb.shoulder, elbow)).toBeCloseTo(long(limb.shoulder, limb.elbow), 6);
        expect(long(elbow, wrist)).toBeCloseTo(long(limb.elbow, limb.wrist), 6);
        expect(long(wrist, guard)).toBeCloseTo(long(limb.wrist, limb.guard), 6);
        expect(long(guard, point)).toBeCloseTo(long(limb.guard, limb.point), 6);
      }
    }
  });

  it("crosses both blades in front of her, right where the old world is cut", () => {
    const { right, left } = limbs!;
    const [x, y] = crown.crossing(right, left, shape);
    expect(x).toBeGreaterThan(0.46);
    expect(x).toBeLessThan(0.54);
    expect(y).toBeGreaterThan(right.guard[1]);
    // each point has passed to the other side of her
    expect(crown.carried(right.point, right, crown.CROWN.crossed, 1, shape)[0]).toBeGreaterThan(0.7);
    expect(crown.carried(left.point, left, crown.CROWN.crossed, -1, shape)[0]).toBeLessThan(0.3);
  });

  it("comes to rest as she was painted, whoever asks for no movement included", () => {
    for (const s of [4, 60, 1e3]) {
      const { right, left } = crown.arms(s, 7);
      for (const a of [...right, ...left]) expect(Math.abs(a)).toBeLessThan(0.012);
      expect(crown.dolly(s)).toEqual({ zoom: 1, tilt: -0 });
      expect(crown.unfolded(s, 1)).toBeCloseTo(1, 2);
    }
  });

  it("lights the steel from the guard down, storms, and sinks to a slow burn that never goes out", () => {
    expect(crown.burn(0, 0, 0).front).toBe(0);
    expect(crown.burn(1, 1, 1)).toMatchObject({ front: 1, level: 2 });
    for (let now = 0; now < 90; now += 0.37) {
      const b = crown.burn(crown.CROWN.calm + 2 + now, now, now % 11);
      expect(b.level).toBeGreaterThanOrEqual(0);
      expect(b.level).toBeLessThanOrEqual(2);
      expect(b.power).toBeLessThan(1.2);
    }
  });

  it("keeps the smoke out of the air that belongs to the glass", () => {
    expect(aura!.top).toBeGreaterThan(0.34);
  });
});

describe("what a visit costs and who it serves", () => {
  it("runs nothing and fetches no footage for a visitor who asks for less motion", () => {
    const front = code("src/front/Front.tsx");
    const pack = code("src/front/pack.ts");
    expect(front).toMatch(/useState<FrontMode>\(\(\) => \(wantsStill\(\) \? 'still' : 'live'\)\)/);
    expect(front).toMatch(/const calm = mode === 'still'/);
    expect(front).toMatch(/s\.hush\(calm\)/);
    expect(front).toMatch(/useVisit\(mode === 'live'/);
    // what such a visitor is given: a picture, its glass, and her eyes where a scene rests on them
    const calm = pack.slice(pack.indexOf("export async function loadStill"), pack.indexOf("const missing = new Set"));
    expect(calm).not.toMatch(/reel\(|loops|moves|her\b/);
    expect(site("src/front/front.css")).toMatch(/@media \(prefers-reduced-motion: reduce\)[^]*animation: none !important/);
  });

  it("opens on her paintings: no footage by itself, and the cinematic only for whoever asks", () => {
    const front = code("src/front/Front.tsx");
    const pack = code("src/front/pack.ts");
    // the loader knows pictures and drawn glass, nothing that is played
    expect(pack).not.toMatch(/parseReel|\.moves|\.loops|take!?\.(path|her|eyes)|trailer/);
    expect(front).not.toMatch(/\.play\(|wholeTake|setTake|addMove|addLoop/);
    // the film is mounted by the button and by nothing else
    expect(front.match(/setFilm\(true\)/g)).toHaveLength(1);
    expect(front).toMatch(/onClick=\{\(\) => setFilm\(true\)\}><Play \/><span>Play the cinematic</);
    expect(front).toMatch(/\{film && PACK\.trailer && <Film/);
    // a pack without a film shows no button that leads nowhere
    expect(front).toMatch(/\{PACK\.trailer && \(\s*<button/);
  });

  it("offers a way in and a way to try again on the loading screen", () => {
    const gate = code("src/front/Gateway.tsx");
    expect(gate).toContain("onClick={onSkip}");
    expect(gate).toContain("onClick={onRetry}");
    expect(gate).toContain("'Escape'");
    expect(gate).not.toMatch(/Lucy|Lucia/);
  });

  it("hands the document a settled visit, so a second character is never downloaded", () => {
    expect(code("src/front/useVisit.ts")).toContain("setLucyVisit('static')");
  });

  it("keeps the rung a visitor chose for the whole visit, and starts the next one over", async () => {
    const visit = await load<{ choose(r: Rung): Rung; chosenRung(): Rung; resetVisit(): void }>("useVisit.ts");
    expect(visit.chosenRung()).toBe("low");
    visit.choose("max");
    expect(visit.chosenRung()).toBe("max");
    visit.resetVisit();
    expect(visit.chosenRung()).toBe("low");
  });

  it("adds no scene library", () => {
    const pkg = JSON.parse(site("package.json")) as { dependencies: Record<string, string> };
    for (const banned of ["three", "@react-three/fiber", "pixi.js", "ogl", "gsap"]) expect(pkg.dependencies[banned], banned).toBeUndefined();
  });
});

describe("rollback and approved art", () => {
  it("keeps the previous poster whole and one constant away", () => {
    const cover = code("src/front/Cover.tsx");
    expect(cover).toMatch(/export const FRONT_PAGE: 'fall' \| 'gold' = '(fall|gold)'/);
    expect(cover).toContain("import('../variations/VariationHeroA')");
    expect(existsSync(join(SITE, "public", "lucy-live"))).toBe(true);
    expect(code("src/main.tsx")).toContain('<Route path="/" element={<Cover />} />');
  });

  it("carries the approved pictures and nothing else: no film, no footage, no model", () => {
    const at = "packages/site/src/front/pack-v6/";
    const tracked = execFileSync("git", ["ls-files", "packages/site/src/front"], { cwd: REPO, encoding: "utf8" }).split("\n").filter(Boolean);
    const media = tracked.filter((f) => !/\.(tsx?|css)$/.test(f));
    const states = ["zero", "heaven", "hell", "ultra"];
    const allowed = [
      ...states.flatMap((s) => ["", "-s", "-flow", "-relief"].map((k) => `lucy-${s}${k}.webp`)),
      "lucy-heaven-eyes.webp", "lucy-heaven-lids.webp", "lucy-ultra-lids.webp",
      // the three approved smokes of her blades in one picture, and which part of it her arms are
      "lucy-ultra-aura.webp", "lucy-ultra-limbs.webp",
      // drawn wings: lines, not pictures
      "glass-heaven.fpk", "glass-hell.fpk", "glass-ultra.fpk",
    ].map((f) => at + f);
    expect(media.filter((f) => !f.startsWith(`${at}line/`)).sort()).toEqual(allowed.sort());
    expect(media.filter((f) => f.startsWith(`${at}line/`)).every((f) => /\/(blade|hilt|lacquer|mouth)-\w+(-s)?\.webp$/.test(f))).toBe(true);
    const index = site("src/front/pack-v6/index.ts");
    expect(index).not.toMatch(/trailer|\btake\b|\bmoves\b|\bloops\b|\.mp4/);
    // the loading screen names a true total only if every size is true
    const from = new Map([...index.matchAll(/^import (\w+) from '\.\/([^'?]+)/gm)].map(([, name, file]) => [name!, file!]));
    const declared = [...index.matchAll(/src: (\w+), bytes: (\d+)/g)];
    expect(declared).toHaveLength(from.size);
    for (const [, name, bytes] of declared) expect(statSync(join(FRONT, "pack-v6", from.get(name!)!)).size, name).toBe(Number(bytes));
  });
});

describe("product truth on the front page", () => {
  const files = readdirSync(FRONT).filter((f) => /\.tsx?$/.test(f) && f !== "lab.ts");
  const all = files.map((f) => code(`src/front/${f}`)).join("\n");

  it("carries none of the banned words", () => {
    for (const pattern of [/auto-?summon/i, /autonomous/i, /\barmed\b/i, /standing instruction/i, /preauthoriz/i, /\bslots?\b/, /RUNG_SLOTS/, /how many skills/i, /skill-heaven\.dev/, /\bnpx\b/]) {
      expect(all, String(pattern)).not.toMatch(pattern);
    }
    for (const phrase of AUTHORITY_PHRASES) {
      if (phrase === "armed" || phrase === "verbatim") continue;
      expect(all.toLowerCase(), phrase).not.toContain(phrase.toLowerCase());
    }
  });

  // Founder, 2026-12-26. Ultra's supervised run passed on 3 December (#126), and the ordinary start that the
  // token figure was compared with has no saved record.
  it("says what is provisional, and shows no figure without a record", () => {
    const front = site("src/front/Front.tsx");
    expect(front).toContain("<b>Provisional.</b>");
    expect(front).toContain('<p className="tag">Provisional</p>');
    expect(front).toContain("{LADDER_WIP}");
    expect(front).not.toMatch(/supervised run to come/i);
    expect(front).not.toMatch(/measured \(historical\)|DOSES/);
  });

  // The same day: Heaven asks what needs solving. It doesn't ask which skills to bring.
  it("frames Heaven as narrowing the problem down, never as choosing skills", () => {
    const front = site("src/front/Front.tsx");
    expect(front).toMatch(/It asks what needs solving, a few questions at a time, and narrows down to the gap with you\. The agent may\s+suggest a skill; it brings none in by itself\./);
    expect(front).not.toMatch(/chosen tightly|you choose\s+whether to summon/);
    // the engine leaves its folder behind and clears it later (packages/skill-summon/src/summon/session.ts)
    expect(front).toMatch(/The only writes went to a temporary folder, which is cleared later\./);
  });

  it("takes commands, figures and links from the product file, never from memory", () => {
    expect(all).toContain("PLATFORM_COMMANDS[platform].agentPlugin");
    expect(all).not.toMatch(/install-agent-plugin|install\.sh/);
    expect(all).not.toMatch(/19[,_]?661|20[,_]?176|28[,_]?379/);
    for (const id of ["zero", "heaven", "hell", "ultra"] as Surface[]) {
      expect(Object.values(RUNG_BAND)).toContain(id);
      expect(site("src/front/Front.tsx")).toMatch(new RegExp(`${id}: \\{ label:`));
    }
    for (const link of ["/start", "/live", "/landing", "/console", "/instrument"]) expect(all).toContain(`to="${link}"`);
  });
});

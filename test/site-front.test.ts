import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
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

const stage = await load<{
  CUT: Record<string, number>;
  parted(since: number, mode?: number): number;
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
  INSTANCE_FLOATS: number;
  VERTEX_FLOATS: number;
  shardMesh(seed: number): Float32Array;
}>("stage/glass.ts");
const reel = await load<{
  parseReel(b: ArrayBuffer): { samples: Uint8Array[]; n: number; split: number; matte: number[] };
  groupsWanted(frame: number, dir: 1 | -1, head: { n: number; gop: number }, round: boolean, ahead?: number): number[];
}>("stage/reel.ts");
const scenes = await load<{
  SCENES: { id: string; rungs: Rung[] }[];
  readingAt(scene: number, through: number): Rung;
  depthOf(r: Rung): { scene: string; through: number };
  viewFor(scene: string, surface: Surface, aspect: number): { word?: string; h: number };
}>("scenes.ts");
const pack = await load<{
  tally(sizes: readonly number[], tell: (p: { have: number; total: number }) => void): (i: number, got: number) => void;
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

  it("allows at most one impact frame a second, however fast the input", () => {
    expect(stage.CUT.impact).toBe(0.046);
    expect(stage.CUT.calm).toBeGreaterThanOrEqual(1);
    const src = code("src/front/stage/stage.ts");
    expect(src).toMatch(/this\.time - this\.lastImpact > CUT\.calm/);
    expect(src).toMatch(/else t\.soft = true/);
  });

  it("turns the same blow towards the newest request while it is still winding up", () => {
    const src = code("src/front/stage/stage.ts");
    expect(src).toMatch(/if \(t && t\.struck < 0\)/);
    expect(src).toMatch(/this\.queued = \{ surface, rung \}/);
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
    const scene = { t: 0, aspect: 1.6, focus: [0.2, 0.1] as const };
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
          const o = k * glass.INSTANCE_FLOATS;
          const size = Math.max(before[o + 7]!, g.data[o + 7]!);
          // Hell sends its shards outward for good: one that has left the picture may start again at the middle
          const gone = Math.abs(before[o]!) > scene.aspect + size || Math.abs(before[o + 1]!) > 1 + size;
          if (size < 0.02 || gone) continue;
          const moved = Math.hypot(g.data[o]! - before[o]!, g.data[o + 1]! - before[o + 1]!);
          expect(moved, `shard ${k} towards ${s}`).toBeLessThan(0.6);
        }
        before = g.data.slice();
      }
    }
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
    expect(reel.groupsWanted(12, 1, head, false)).toEqual([2, 3]);
    expect(reel.groupsWanted(12, -1, head, false)).toEqual([2, 1]);
    expect(reel.groupsWanted(72, 1, head, false)).toEqual([14]);
    expect(reel.groupsWanted(72, 1, head, true)).toEqual([14, 0]);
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

describe("what a visit costs and who it serves", () => {
  it("starts no engine and no footage for a visitor who asks for less motion", () => {
    const front = code("src/front/Front.tsx");
    expect(front).toMatch(/useState<FrontMode>\(\(\) => \(wantsStill\(\) \? 'still' : 'live'\)\)/);
    expect(front).toMatch(/if \(mode !== 'live' \|\| !host\) return undefined/);
    expect(front).toMatch(/useVisit\(mode === 'live'/);
    expect(site("src/front/front.css")).toMatch(/@media \(prefers-reduced-motion: reduce\)[^]*animation: none !important/);
  });

  it("keeps Skip on stills: footage in flight is stopped and none is asked for later", () => {
    const front = code("src/front/Front.tsx");
    expect(front).toContain("if (how === 'skip') film.current.abort()");
    expect(front).toMatch(/phase !== 'open' \|\| choseStills\(\)\) return undefined/);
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

  it("adds no scene library", () => {
    const pkg = JSON.parse(site("package.json")) as { dependencies: Record<string, string> };
    for (const banned of ["three", "@react-three/fiber", "pixi.js", "ogl", "gsap"]) expect(pkg.dependencies[banned], banned).toBeUndefined();
  });
});

describe("rollback and private art", () => {
  it("keeps the previous poster whole and one constant away", () => {
    const cover = code("src/front/Cover.tsx");
    expect(cover).toMatch(/export const FRONT_PAGE: 'fall' \| 'gold' = '(fall|gold)'/);
    expect(cover).toContain("import('../variations/VariationHeroA')");
    expect(existsSync(join(SITE, "public", "lucy-live"))).toBe(true);
    expect(code("src/main.tsx")).toContain('<Route path="/" element={<Cover />} />');
  });

  it("carries no unapproved picture or clip", () => {
    const tracked = execFileSync("git", ["ls-files", "packages/site/src/front"], { cwd: REPO, encoding: "utf8" }).split("\n").filter(Boolean);
    expect(tracked.filter((f) => /\.(png|jpe?g|webp|avif|mp4|webm|mov|fpk|glb)$/i.test(f))).toEqual([]);
    expect(tracked.some((f) => f.includes("pack-v6"))).toBe(false);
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

  it("says what is provisional, historical and still to come", () => {
    const front = site("src/front/Front.tsx");
    expect(front).toMatch(/Provisional\./);
    expect(front).toContain("{LADDER_WIP}");
    expect(front).toContain("Provisioned · supervised run to come");
    expect(front).toContain("measured (historical)");
    expect(front).toContain("{DOSES.scope}");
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

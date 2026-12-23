# Probe M0 (U10): Live Canon Tree Projections (`https://gaiaskilltree.com`)

**Date:** 2026-11-23T04:30Z (`2026-11-23T12:30+08:00`)  
**Unit:** U10 ("the runtime follows the canon Tree")  
**Target:** `https://gaiaskilltree.com`  
**Runs:** `n = 2` sequential `fetch(url, { cache: "no-store" })` requests per endpoint in Node `v22.23.1`.

## Exact Probe Command

```sh
node -e '
(async () => {
  const urls = [
    "https://gaiaskilltree.com/graph/named/index.json",
    "https://gaiaskilltree.com/graph/gaia.json",
    "https://gaiaskilltree.com/graph/arbor/runtime/index.json",
    "https://gaiaskilltree.com/graph/arbor/edges.json",
    "https://gaiaskilltree.com/graph/arbor/runtime/addy-osmani/source-driven-development/c05a190b4edd61039ebfba00cf6db26a977ff383e613da529a84778850262d7f.json",
    "https://gaiaskilltree.com/graph/installability/index.json",
    "https://gaiaskilltree.com/graph/arbor/skill-index.json",
    "https://gaiaskilltree.com/graph/arbor/provenance.json",
    "https://gaiaskilltree.com/graph/arbor/identity.json",
    "https://gaiaskilltree.com/graph/arbor-identity.json"
  ];
  for (const url of urls) {
    const runs = [];
    for (let i = 0; i < 2; i++) {
      const t0 = performance.now();
      const res = await fetch(url, { cache: "no-store" });
      const buf = Buffer.from(await res.arrayBuffer());
      const ms = Math.round((performance.now() - t0) * 10) / 10;
      let rev = {};
      if (res.ok && i === 0) {
        const j = JSON.parse(buf.toString("utf8"));
        rev = {
          schema: j.schema ?? j.$schema ?? null,
          generatedAt: j.generatedAt ?? null,
          runtimeVersion: j.runtimeVersion ?? null,
          edgeSetVersion: j.edgeSetVersion ?? null,
          indexPath: j.indexPath ?? null,
          inputDigest: j.inputDigest ?? null,
          sourceRevision: j.sourceRevision ?? null,
          subject: j.subject ?? null,
          topKeys: Object.keys(j),
        };
      }
      runs.push({
        run: i + 1,
        status: res.status,
        bytes: buf.length,
        ms,
        cacheControl: res.headers.get("cache-control"),
        etag: res.headers.get("etag"),
        lastModified: res.headers.get("last-modified"),
        age: res.headers.get("age"),
        rev: i === 0 ? rev : undefined,
      });
    }
    console.log(JSON.stringify({ url, runs }));
  }
})();
'
```

Counts check for `named/index.json` and `installability/index.json`:

```sh
node -e '
(async () => {
  const res = await fetch("https://gaiaskilltree.com/graph/installability/index.json", { cache: "no-store" });
  const j = await res.json();
  console.log("installability:", { schema: j.schema, indexPath: j.indexPath, observations: j.observations, skillsCount: Object.keys(j.skills).length });
  const res2 = await fetch("https://gaiaskilltree.com/graph/named/index.json", { cache: "no-store" });
  const j2 = await res2.json();
  console.log("named:", { generatedAt: j2.generatedAt, bucketsCount: Object.keys(j2.buckets).length, awaitingCount: (j2.awaitingClassification ?? []).length });
})();
'
```

## Measured Results (`n = 2`)

| Path | Status (Run 1 / Run 2) | Size (bytes, uncompressed) | Wall time Run 1 / Run 2 (ms) | `Cache-Control` | `ETag` | `Last-Modified` | `Age` | Carries Tree commit / revision? |
|---|---|---|---|---|---|---|---|---|
| `/graph/named/index.json` | 200 / 200 | 2,678,363 | 515.1 / 187.7 | `max-age=600` | `W/"6b0384b6-28de5b"` | `Mon, 23 Nov 2026 00:11:34 GMT` | `13` / `13` | No commit SHA; carries `generatedAt: "2026-11-21"` (229 buckets, 46 `awaitingClassification`) |
| `/graph/gaia.json` | 200 / 200 | 901,371 | 110.1 / 98.1 | `max-age=600` | `W/"6b0384b6-dc0fb"` | `Mon, 23 Nov 2026 00:11:34 GMT` | `12` / `12` | No commit SHA; carries `generatedAt: "2026-11-21T15:41:54Z"`, `$schema: "https://gaiaskilltree.com/schema/graph.schema.json"` (317 generic skills, 501 edges) |
| `/graph/arbor/runtime/index.json` | 200 / 200 | 5,859 | 100.0 / 83.9 | `max-age=600` | `W/"6b0384b6-16e3"` | `Mon, 23 Nov 2026 00:11:34 GMT` | `12` / `12` | No commit SHA; carries `schema: "gaia.arbor-runtime-index/v1"`, `runtimeVersion: "gaia.arbor-runtime/v1"`, 22 `subjects` |
| `/graph/arbor/edges.json` | 200 / 200 | 9,139 | 100.7 / 101.6 | `max-age=600` | `W/"6b0384b6-23b3"` | `Mon, 23 Nov 2026 00:11:34 GMT` | `11` / `11` | No commit SHA; carries `schema: "gaia.arbor-edge-index/v1"`, `edgeSetVersion: "gaia.arbor-edge/v1"`, 3 `edges`, `coverage.pairsEvaluated: 0` |
| `/graph/arbor/runtime/addy-osmani/source-driven-development/c05a190b4edd61039ebfba00cf6db26a977ff383e613da529a84778850262d7f.json` | 200 / 200 | 8,745 | 111.1 / 84.1 | `max-age=600` | `W/"6b0384b6-2229"` | `Mon, 23 Nov 2026 00:11:34 GMT` | `11` / `11` | No commit SHA; carries `schema: "gaia.arbor-runtime/v1"`, `subject.contentSha256`, `inputDigest` |
| `/graph/installability/index.json` | 200 / 200 | 368,750 | 113.7 / 91.4 | `max-age=600` | `W/"6b0384b6-5a06e"` | `Mon, 23 Nov 2026 00:11:34 GMT` | `11` / `11` | No commit SHA; carries `schema: "gaia.installability/v1"`, `indexPath: "docs/graph/named/index.json"`, `observations: []`, 482 `skills` |
| `/graph/arbor/skill-index.json` | 404 / 404 | 9,379 (HTML 404) | 84.1 / 90.7 | `null` | `null` | `null` | `266` / `266` | Not yet published on live site (pending TREE-INDEX PR #2490 merge) |
| `/graph/arbor/provenance.json` | 404 / 404 | 9,379 (HTML 404) | 77.5 / 78.7 | `null` | `null` | `null` | `265` / `265` | Not published |
| `/graph/arbor/identity.json` | 404 / 404 | 9,379 (HTML 404) | 75.7 / 89.2 | `null` | `null` | `null` | `265` / `265` | Not published |
| `/graph/arbor-identity.json` | 404 / 404 | 9,379 (HTML 404) | 82.7 / 103.6 | `null` | `null` | `null` | `264` / `264` | Not published |

## Negative Results and Design Implications

1. **`/graph/arbor/skill-index.json` returns HTTP 404 on live `https://gaiaskilltree.com` today.**
   - Expected until `gaia-skill-tree` PR #2490 (`infra/arbor-ultra-126-retrieval-index` -> `dev/arbor-ultra-126` -> `main`) is merged and deployed.
   - Therefore, live HTTP reads against the default source must try `${rootUrl}/graph/arbor/skill-index.json` first and, on 404, fall back to `${rootUrl}/graph/named/index.json` (building an unenriched in-memory index, with no invented `invocation`).
   - Also, `named/index.json` is ~2.68 MB uncompressed (and took 515.1 ms on the first fetch in our warm environment, ~187.7 ms on repeat; a cold TCP/TLS connection with `gaia.json` or full Arbor runtime files can take longer), so `DEFAULT_TREE_FETCH_TIMEOUT_MS = 4000` is reasonable for individual requests while failing over quickly when the network is stalled or down.

2. **Live public Tree projections carry NO Git commit SHA and NO Arbor identity projection (Tree-side request).**
   - None of `/graph/named/index.json`, `/graph/gaia.json`, `/graph/arbor/runtime/index.json`, `/graph/arbor/edges.json`, or `/graph/installability/index.json` carries a Git commit SHA.
   - `/graph/arbor/provenance.json`, `/graph/arbor/identity.json`, and `/graph/arbor-identity.json` all return HTTP 404.
   - Per `TREE-INDEX`'s `INDEX-HANDOFF.md`, `docs/graph/arbor/skill-index.json` uses a content-digest `sourceRevision` (`sha256:...`, equal to `sourceDigest`) rather than a 40-char Git commit, and carries no per-skill `contentSha256`.
   - **Tree-side request:** The live public Tree does not yet publish `/graph/arbor/identity.json` (or per-skill `contentSha256` on `skill-index.json`), and `skill-index.json` uses a content-digest `sourceRevision` (`sha256:...`). While the live site publishes no identity projection, `resolveArborIdentity` on live HTTP (a) and persisted HTTP cache (c) honestly reports `identity-unproven` (`no-identity-context`) rather than borrowing a stale bundled pin across revisions.
   - Conversely, on a local Tree checkout (read path (b)), `registry/named/<id>.md` bytes ARE locally reachable, so Skill Heaven can derive exact `contentSha256` and canonical `sourceUrl` from confined local Tree files and bind the identity context to that local index's `sourceRevision` (supporting both 40-hex commits and `sha256:[0-9a-f]{64}` digests), achieving `content-pinned` Arbor joins offline.
   - **Superseded 2026-12-03 (founder ruling H1):** the Tree now publishes `gaia.arbor-identity/v1` at `docs/graph/arbor/identity.json` (`/graph/arbor/identity.json`). Skill Heaven reads that file on every path, including a local Tree checkout, and no longer derives pins from `registry/named/` bytes. See SPEC §4.4.

3. **Unenriched skills and absent `invocation`.**
   - Canon Tree `gaia.skill-index/v2` omits `docs[].invocation`, `stats.floor`, and `stats.floorCalibration`.
   - Live `/graph/named/index.json` has 46 `awaitingClassification` skills and no `expansions`/`terms` or `invocation` field; `gaia.json` has 317 generic skills while `installability/index.json` lists 482 skills.
   - Skill Heaven must keep absent values absent (no `"any"` filler, no bundled floor inside the Tree's schema) and disclose unenriched ranking (`expansions.length === 0`) honestly.

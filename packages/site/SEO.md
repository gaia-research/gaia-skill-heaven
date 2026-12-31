# Organic discovery: crawlable guide layer

Baseline checked 2026-12-29: the public homepage returned HTTP 200 with 737 bytes of raw HTML, an empty React mount, no body links, canonical or sharing tags. The deployed /how/ and /start/ returned 404; existing navigation uses hash fragments. Project sitemap and project robots.txt returned 404; the shared host root robots.txt also returned 404.

Google Search Central recommends [real crawlable links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable), [non-fragment URLs](https://developers.google.com/search/docs/crawling-indexing/url-structure), [static rendering for JS sites](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), and [consistent canonical signals](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls). The project deliberately preserves its HashRouter (legacy bookmarks, cinematic transitions and tests). The additive guides are readable references, not fragment redirects, hidden doorway pages, or search-engine-specific responses. Root raw HTML carries a no-script-readable introduction and links; the rendered footer also links to the guide hub. No paid SEO, external dependencies, data collection, claims about popularity or ranking.

## Query intents and destination
- Skill Heaven / Gaia AI agent skills: homepage.
- How to install Skill Heaven, Claude Code skill plugin, portable Agent Plugin: install guide.
- On-demand AI agent skills, summon skill without installing: summon workflow.
- Skill Zero / Hell / Ultra, skill entropy: modes and limits.
- Skill Heaven Codex compatibility, what is verified: compatibility and evidence guide.

Guide text is conservative, sourced to current product/README/release contracts, and links to the interactive harness selector rather than copying all changing commands or version numbers. Maintain these explanations when product truth changes; no keyword stuffing.

## Free owner-side follow-up after reviewed deploy
1. Open https://search.google.com/search-console/ and add the exact URL-prefix property https://gaia-research.github.io/gaia-skill-heaven/ (not deferred skill-heaven.dev). Verify ownership through an existing authorized method; if verification requires a site file or HTML tag, provide the exact official verification artifact through normal review. Do not publish credentials or sign-in details.
2. Submit https://gaia-research.github.io/gaia-skill-heaven/sitemap.xml. Google reads robots.txt at the **host root**, not the project subdirectory. Do not create a misleading project-path robots policy. Verify no indexing restrictions and inspect the live root and all guide URLs via URL Inspection.
3. Check that sitemap is fetchable, each URL returns 200, selected canonical agrees with the declared URL, and the indexed/crawl reports list actual URLs rather than fragments. Submit indexing requests for homepage and guides when appropriate, not repeated automated requests. Record the status rather than promising indexing.
4. Baseline Search Console impressions/clicks/CTR by page and query before or just after launch; compare 28-day windows when enough data exists. Note seasonal effects and small samples. Index eligibility is not a ranking or traffic claim. No paid backlinks or bulk submissions.
5. Each guide owner maintains exact linked docs, accurate compatibility limits, and useful nonduplicative content. A later independently reviewed router migration may make the interactive pages directly indexable; this patch deliberately keeps those fragment routes working unchanged.

## Verification
Build from repo root with `npm ci && npm -w @gaia-skill-heaven/site run build`. The build itself validates the sitemap, unique canonical URLs/title/descriptions, exact links, one H1 per page, JavaScript-free guides and share asset. GitHub Pages deployment copies installers separately as before; no changes to deployment, permissions or the plugin.

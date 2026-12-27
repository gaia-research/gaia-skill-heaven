// @gaia-skill-heaven/status — the one Skill Heaven status model.
// docs/CONTROL-PLANE.md is the design of record.
export * from "./model.js";
export * from "./sanitize.js";
export * from "./tokens.js";
export * from "./render.js";
export * from "./adapters.js";
export * from "./compat.js";
export * from "./console-host.js";
export * from "./console-state.js";
export * from "./console-view.js";
export * from "./install-plan.js";
// Fixtures are deliberately NOT re-exported: runtime projections import the
// package root and therefore cannot reach design data. The site prototype and
// tests import "./fixtures.js" explicitly.
// observation.ts and host-capabilities.ts are contract v0 for the Living Tree and
// no projection uses them yet, so they stay out of the root and of every bundle.

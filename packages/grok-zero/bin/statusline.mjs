// The status-line script a grok-zero session runs (see ../src/statusline.ts), in the session's
// folder. Grok starts it several times a second during a turn, so everything loads in this one
// process. The loader uses only our own settings. Without it (this door was installed without its
// dependencies) print nothing, so the row is absent rather than an error.
try {
  await import("skill-zero/load-typescript");
} catch {
  process.exit(0);
}
await import("../src/statusline-cli.ts");

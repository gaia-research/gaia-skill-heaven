// The status-line script a grok-zero session runs (see ../src/statusline.ts). Grok starts it
// several times a second during a turn, so tsx is loaded in this process instead of a second
// one. Without tsx it prints nothing, so the row is absent rather than an error.
try {
  (await import("tsx/esm/api")).register();
} catch {
  process.exit(0);
}
await import(new URL("../src/statusline-cli.ts", import.meta.url).href);

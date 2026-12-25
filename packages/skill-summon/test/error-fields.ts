import { ERROR_META_KEY } from "../src/mcp/server.js";

/** The fields of an error of `summon`. `structuredContent` is only for what the output schema describes (#419). */
export function errorFields(result: { isError?: unknown; _meta?: unknown }): Record<string, unknown> & { error: Record<string, unknown> } {
  return (result._meta as Record<string, Record<string, unknown> & { error: Record<string, unknown> }>)[ERROR_META_KEY]!;
}

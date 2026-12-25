// #419: a client that has listed the tools checks every reply against the tool's output schema, errors too, and throws
// its own complaint instead of showing ours. So every client in the summon server's tests lists the tools first: a
// reply that does not fit, of any kind, fails the test that gets it.
import { expect } from "vitest";

if (/[\\/]skill-summon[\\/]test[\\/]/.test(expect.getState().testPath ?? "")) {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const listed = new WeakSet<object>();
  const callTool = Client.prototype.callTool;
  Client.prototype.callTool = async function (...args) {
    if (!listed.has(this)) {
      listed.add(this);
      await this.listTools();
    }
    return callTool.apply(this, args);
  };
}

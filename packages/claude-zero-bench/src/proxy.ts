// A loopback HTTPS CONNECT proxy with a host allowlist. Under confinement the
// Seatbelt profile only lets the trial's process tree reach THIS port, so
// every outbound connection (the harness's and any Bash child's) is either an
// allowlisted CONNECT host:443 or refused — and either way it is logged. It
// sees hostnames only; TLS is never terminated or inspected.

import http from "node:http";
import net from "node:net";

/** What Claude Code itself needs to run a session (probed, 2.1.335). Its
 * telemetry hosts are deliberately absent: denied requests are logged and the
 * harness carries on. */
export const HARNESS_HOSTS = ["api.anthropic.com"] as const;

export interface ProxyEvent {
  at: string;
  method: string;
  host: string;
  port: number | null;
  allowed: boolean;
}

export interface RunningProxy {
  port: number;
  events: ProxyEvent[];
  close(): Promise<void>;
}

export function startProxy(allowHosts: readonly string[]): Promise<RunningProxy> {
  const allow = new Set(allowHosts);
  const events: ProxyEvent[] = [];
  const sockets = new Set<net.Socket>();
  const server = http.createServer((req, res) => {
    let host = "";
    try {
      host = new URL(req.url ?? "").hostname;
    } catch {
      host = String(req.headers.host ?? "");
    }
    events.push({ at: new Date().toISOString(), method: req.method ?? "?", host, port: null, allowed: false });
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("claude-zero-bench proxy: plain HTTP is not allowed\n");
  });
  server.on("connect", (req, client: net.Socket, head: Buffer) => {
    sockets.add(client);
    client.on("close", () => sockets.delete(client));
    const target = req.url ?? "";
    const idx = target.lastIndexOf(":");
    const host = (idx > 0 ? target.slice(0, idx) : target).toLowerCase();
    const port = idx > 0 ? Number(target.slice(idx + 1)) : NaN;
    const ok = port === 443 && allow.has(host);
    events.push({ at: new Date().toISOString(), method: "CONNECT", host, port: Number.isFinite(port) ? port : null, allowed: ok });
    if (!ok) {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const upstream = net.connect(443, host, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on("close", () => sockets.delete(upstream));
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") return reject(new Error("proxy did not bind"));
      resolve({
        port: addr.port,
        events,
        close: () =>
          new Promise<void>((r) => {
            for (const s of sockets) s.destroy();
            server.close(() => r());
          }),
      });
    });
  });
}

export function summarizeEvents(events: ProxyEvent[]): Array<{ host: string; port: number | null; allowed: boolean; count: number }> {
  const m = new Map<string, { host: string; port: number | null; allowed: boolean; count: number }>();
  for (const e of events) {
    const k = `${e.host}|${e.port}|${e.allowed}`;
    const cur = m.get(k);
    if (cur) cur.count++;
    else m.set(k, { host: e.host, port: e.port, allowed: e.allowed, count: 1 });
  }
  return [...m.values()].sort((a, b) => a.host.localeCompare(b.host));
}

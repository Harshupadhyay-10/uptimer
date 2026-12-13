import { createServer, Server } from "node:http";
import { AddressInfo } from "node:net";

/**
 * A tiny local website for uptimer to monitor. Tests get predictable
 * responses (healthy, failing, slow, redirecting) without depending on
 * the public internet.
 */
export class StubSite {
  private server: Server;
  readonly hits = new Map<string, number>();
  baseURL = "";

  constructor() {
    this.server = createServer((req, res) => {
      const path = (req.url ?? "/").split("?")[0];
      this.hits.set(path, (this.hits.get(path) ?? 0) + 1);

      if (path.startsWith("/status/")) {
        res.writeHead(Number(path.split("/")[2])).end();
      } else if (path.startsWith("/slow/")) {
        const ms = Number(path.split("/")[2]);
        setTimeout(() => res.writeHead(200).end("slow"), ms);
      } else if (path === "/redirect") {
        res.writeHead(302, { Location: "/status/200" }).end();
      } else {
        res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
      }
    });
  }

  async start() {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.baseURL = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  /** A unique URL per call. Uptimer stores URLs as UNIQUE, so tests must not reuse them. */
  url(path = "/ok") {
    return `${this.baseURL}${path}?t=${Math.random().toString(36).slice(2, 10)}`;
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

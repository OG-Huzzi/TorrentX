import { describe, expect, it } from "vitest";
import { shouldPreconnect } from "../src/services/preconnect.js";
import { preconnectSources } from "../src/services/preconnect.js";
import type { HttpClient } from "../src/services/http-client.js";

/** A stand-in client that records which URLs were probed. */
function fakeHttp(behaviour: (url: string) => Promise<string> = async () => "ok"): HttpClient & {
  probed: string[];
} {
  const probed: string[] = [];
  const client = {
    probed,
    async text(url: string, signal?: AbortSignal) {
      probed.push(url);
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      return behaviour(url);
    },
  };
  return client as unknown as HttpClient & { probed: string[] };
}

describe("shouldPreconnect", () => {
  it("is on for a direct connection", () => {
    expect(shouldPreconnect({})).toBe(true);
  });

  it("is off behind Tor or any proxy, where the warm-up would be wasted", () => {
    expect(shouldPreconnect({ tor: true })).toBe(false);
    expect(shouldPreconnect({ socks5Proxy: "socks5h://127.0.0.1:9050" })).toBe(false);
    expect(shouldPreconnect({ httpProxy: "http://127.0.0.1:8118" })).toBe(false);
    expect(shouldPreconnect({ sourceProxyUrl: "https://proxy/x" })).toBe(false);
  });
});

describe("preconnectSources", () => {
  it("probes every host once with its cheap path", async () => {
    const http = fakeHttp();
    const result = await preconnectSources(http, { hosts: ["yts.gg", "apibay.org"] });

    expect(result.warmed).toEqual(["yts.gg", "apibay.org"]);
    expect(result.failed).toEqual([]);
    expect(http.probed).toContain("https://yts.gg/api/v2/list_movies.json?limit=1");
    expect(http.probed).toContain("https://apibay.org/q.php?q=a");
  });

  it("records a failing host without failing the whole warm-up", async () => {
    const http = fakeHttp(async (url) => {
      if (url.includes("bad.example")) throw new Error("offline");
      return "ok";
    });
    const result = await preconnectSources(http, { hosts: ["good.example", "bad.example"] });

    expect(result.warmed).toEqual(["good.example"]);
    expect(result.failed).toEqual(["bad.example"]);
  });

  it("gives up on a host that never answers", async () => {
    const http = fakeHttp(
      () => new Promise<string>((_resolve, reject) => {
        setTimeout(() => reject(new Error("timeout")), 5_000);
      }),
    );
    const startedAt = Date.now();
    const result = await preconnectSources(http, { hosts: ["slow.example"], timeoutMs: 50 });

    expect(result.failed).toEqual(["slow.example"]);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it("stops when the caller aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    const http = fakeHttp();
    const result = await preconnectSources(http, {
      hosts: ["a.example", "b.example"],
      signal: controller.signal,
    });
    expect(result.warmed).toEqual([]);
  });
});

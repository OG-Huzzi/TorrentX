import { afterEach, describe, expect, it, vi } from "vitest";
import { createConfig } from "../src/core/config.js";
import { HttpClient } from "../src/services/http-client.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function directConfig(overrides: Parameters<typeof createConfig>[0] = {}) {
  return createConfig({
    httpProxy: undefined,
    socks5Proxy: undefined,
    sourceProxyUrl: undefined,
    proxyFallback: false,
    ...overrides,
  });
}

describe("HttpClient", () => {
  it("uses the configured proxy template for source requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpClient(
      directConfig({
        sourceProxyUrl: "https://proxy.example/fetch?target={url}",
      }),
    );
    await expect(client.text("https://source.example/search?q=test")).resolves.toBe("ok");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://proxy.example/fetch?target=https%3A%2F%2Fsource.example%2Fsearch%3Fq%3Dtest",
      expect.objectContaining({
        headers: expect.objectContaining({
          "accept-language": "en-US,en;q=0.9",
        }),
      }),
    );
    await client.destroy();
  });

  it("flags Cloudflare bot-check responses without retrying them", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<title>Just a moment...</title>", {
        status: 403,
        headers: { "cf-mitigated": "challenge" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpClient(directConfig());
    await expect(client.text("https://challenged.example/")).rejects.toMatchObject({
      status: 403,
      botCheck: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await client.destroy();
  });

  it("isolates dispatcher and fallback settings per HttpClient instance", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<title>Just a moment...</title>", {
        status: 403,
        headers: { "cf-mitigated": "challenge" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const proxiedWithFallback = new HttpClient(
      directConfig({
        httpProxy: "http://127.0.0.1:8118",
        proxyFallback: true,
      }),
    );
    const strictClient = new HttpClient(directConfig());

    await expect(strictClient.text("https://challenged.example/")).rejects.toMatchObject({
      status: 403,
      botCheck: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await proxiedWithFallback.destroy();
    await strictClient.destroy();
  });

  it("normalizes HTTP_PROXY values that omit the scheme", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpClient(
      directConfig({
        httpProxy: "127.0.0.1:8118",
      }),
    );
    await expect(client.text("https://source.example/test")).resolves.toBe("ok");
    await client.destroy();
  });
});

import { describe, expect, it, beforeEach } from "vitest";
import { CatalogService } from "../src/core/catalog-service.js";
import { createConfig } from "../src/core/config.js";
import { resetCinemetaCache } from "../src/sources/cinemeta.js";
import type { HttpClient } from "../src/services/http-client.js";

/** A client whose behaviour the test controls. */
function stubHttp(behaviour: () => Promise<unknown>): HttpClient & { calls: number } {
  const client = {
    calls: 0,
    async json() {
      client.calls += 1;
      return behaviour();
    },
    async text() {
      client.calls += 1;
      return behaviour();
    },
  };
  return client as unknown as HttpClient & { calls: number };
}

const CONFIG = createConfig({ tmdbApiKey: undefined, omdbApiKey: undefined });

describe("catalogue circuit breaker", () => {
  beforeEach(() => {
    // The catalogue cache is process-wide by design (the engine and the
    // Torrentio adapter share it), so tests must start from a clean slate.
    resetCinemetaCache();
  });

  it("stops asking after a failure, so one bad lookup does not slow every search", async () => {
    const http = stubHttp(async () => {
      throw new Error("network down");
    });
    const catalog = new CatalogService(CONFIG, http);

    expect(await catalog.best("dune")).toBeUndefined();
    const afterFirst = http.calls;
    expect(afterFirst).toBeGreaterThan(0);

    // The breaker is open: the next lookups answer instantly, without a request.
    expect(await catalog.best("dune")).toBeUndefined();
    expect(await catalog.best("matrix")).toBeUndefined();
    expect(http.calls).toBe(afterFirst);
  });

  it("does not trip on a cancelled search", async () => {
    const http = stubHttp(async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    });
    const catalog = new CatalogService(CONFIG, http);

    expect(await catalog.best("dune")).toBeUndefined();
    const afterFirst = http.calls;
    // A cancelled search is not evidence the catalogue is broken, so the next
    // one must still try.
    expect(await catalog.best("matrix")).toBeUndefined();
    expect(http.calls).toBeGreaterThan(afterFirst);
  });

  it("answers normally when the catalogue is healthy", async () => {
    const http = stubHttp(async () => ({
      metas: [
        {
          id: "tt1160419",
          imdb_id: "tt1160419",
          type: "movie",
          name: "Dune",
          releaseInfo: "2021",
        },
      ],
    }));
    const catalog = new CatalogService(CONFIG, http);
    const best = await catalog.best("dune");
    expect(best?.imdbId).toBe("tt1160419");
  });
});

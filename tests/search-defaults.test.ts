import os from "node:os";
import path from "node:path";
import { mkdtemp } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { CacheService } from "../src/services/cache-service.js";
import { createResult } from "../src/sources/source-utils.js";
import type { SearchResult, SourceAdapter } from "../src/types/search.js";
import { offlineCatalog } from "./helpers/catalog.js";

function sourceReturning(results: SearchResult[]): SourceAdapter {
  return {
    id: "demo",
    name: "Demo",
    reliability: 0.9,
    mediaTypes: ["movie"],
    regions: ["global"],
    async search() {
      return results;
    },
  };
}

function result(over: Partial<SearchResult> & { title: string }): SearchResult {
  return createResult({
    source: "demo",
    sourceReliability: 0.9,
    seeders: 10,
    sizeBytes: 2_000_000_000,
    magnetUri: "magnet:?xt=urn:btih:0000000000000000000000000000000000000001",
    ...over,
  });
}

async function run(results: SearchResult[], options: { minSeeders?: number } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-defaults-"));
  const config = createConfig({ tmdbApiKey: undefined, omdbApiKey: undefined });
  const engine = new SearchEngine(
    [sourceReturning(results)],
    config,
    new CacheService(config.cacheTtlMs, directory),
    undefined,
    offlineCatalog(),
  );
  return engine.search("dune", {
    enrich: false,
    cache: false,
    expandQuery: false,
    ...options,
  });
}

describe("default result hygiene", () => {
  it("hides torrents with no seeders, which cannot download", async () => {
    const report = await run([
      result({ title: "Dune 2021 1080p dead", seeders: 0 }),
      result({ title: "Dune 2021 1080p alive", seeders: 25 }),
    ]);
    expect(report.results.map((entry) => entry.title)).toEqual(["Dune 2021 1080p alive"]);
  });

  it("keeps results from sources that cannot report swarm health", async () => {
    const unknownHealth = createResult({
      title: "Dune 1984 1080p DHT-only",
      source: "btdig",
      sourceReliability: 0.6,
      seeders: 0,
      seedersUnknown: true,
      sizeBytes: 2_000_000_000,
      magnetUri: "magnet:?xt=urn:btih:0000000000000000000000000000000000000002",
    });
    const report = await run([unknownHealth]);
    expect(report.results).toHaveLength(1);
  });

  it("honours an explicit minSeeders of 0", async () => {
    const report = await run(
      [result({ title: "Dune 2021 1080p dead", seeders: 0 })],
      { minSeeders: 0 },
    );
    expect(report.results).toHaveLength(1);
  });

  it("honours a higher explicit minSeeders", async () => {
    const report = await run(
      [
        result({ title: "Dune 2021 1080p weak", seeders: 3 }),
        result({ title: "Dune 2021 1080p strong", seeders: 80 }),
      ],
      { minSeeders: 10 },
    );
    expect(report.results.map((entry) => entry.title)).toEqual(["Dune 2021 1080p strong"]);
  });
});

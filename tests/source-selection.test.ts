import os from "node:os";
import path from "node:path";
import { mkdtemp } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { CacheService } from "../src/services/cache-service.js";
import { createResult } from "../src/sources/source-utils.js";
import type { CatalogTitle } from "../src/sources/cinemeta.js";
import type { MediaType, SourceAdapter } from "../src/types/search.js";
import { offlineCatalog } from "./helpers/catalog.js";

const DUNE: CatalogTitle = { imdbId: "tt1160419", type: "movie", name: "Dune", year: 2021 };

function trackingSource(id: string, mediaTypes: readonly MediaType[]): SourceAdapter & { calls: number } {
  const source = {
    id,
    name: id,
    reliability: 0.8,
    mediaTypes,
    regions: ["global"] as const,
    calls: 0,
    async search() {
      source.calls += 1;
      return [
        createResult({
          title: `Dune (2021) ${id} 1080p`,
          source: id,
          sourceReliability: 0.8,
          seeders: 50,
        }),
      ];
    },
  };
  return source;
}

async function makeEngine(sources: SourceAdapter[], titles: CatalogTitle[] = []) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-selection-"));
  const config = createConfig({ tmdbApiKey: undefined, omdbApiKey: undefined });
  return new SearchEngine(
    sources,
    config,
    new CacheService(config.cacheTtlMs, directory),
    undefined,
    offlineCatalog(titles),
  );
}

describe("media-type aware source selection", () => {
  it("skips a games-only index when searching for a film", async () => {
    const film = trackingSource("film", ["movie"]);
    const games = trackingSource("games", ["game"]);
    const engine = await makeEngine([film, games], [DUNE]);

    await engine.search("dune", { enrich: false, cache: false, expandQuery: false });

    expect(film.calls).toBe(1);
    // A game-repack site cannot answer a film query; querying it only adds
    // latency before the first result appears.
    expect(games.calls).toBe(0);
  });

  it("keeps general-purpose indexes for every media type", async () => {
    const general = trackingSource("general", ["movie", "tv", "anime", "game", "software", "other"]);
    const engine = await makeEngine([general], [DUNE]);

    await engine.search("dune", { enrich: false, cache: false, expandQuery: false });

    expect(general.calls).toBe(1);
  });

  it("uses the resolved catalogue type when the query has no explicit type", async () => {
    const tv = trackingSource("tvonly", ["tv"]);
    const engine = await makeEngine([tv], [DUNE]);

    // Dune resolves to a film, so a TV-only index is not queried.
    await engine.search("dune", { enrich: false, cache: false, expandQuery: false });

    expect(tv.calls).toBe(0);
  });

  it("queries every source when the caller names them explicitly", async () => {
    const film = trackingSource("film", ["movie"]);
    const games = trackingSource("games", ["game"]);
    const engine = await makeEngine([film, games], [DUNE]);

    await engine.search("dune", {
      enrich: false,
      cache: false,
      expandQuery: false,
      source: ["games"],
    });

    expect(games.calls).toBe(1);
  });
});

describe("canonical resolution", () => {
  it("passes the resolved IMDb id to every source", async () => {
    const seen: string[] = [];
    const source: SourceAdapter = {
      id: "spy",
      name: "Spy",
      reliability: 0.8,
      mediaTypes: ["movie"],
      regions: ["global"],
      async search(request) {
        seen.push(request.intent.canonicalImdbId ?? "none");
        return [];
      },
    };
    const engine = await makeEngine([source], [DUNE]);

    const report = await engine.search("dune", { enrich: false, cache: false, expandQuery: false });

    expect(seen).toEqual(["tt1160419"]);
    expect(report.intent.canonicalTitle).toBe("Dune");
    expect(report.intent.canonicalType).toBe("movie");
  });

  it("honours an explicit canonical choice without asking the catalogue", async () => {
    const seen: string[] = [];
    const source: SourceAdapter = {
      id: "spy",
      name: "Spy",
      reliability: 0.8,
      mediaTypes: ["movie"],
      regions: ["global"],
      async search(request) {
        seen.push(request.intent.canonicalImdbId ?? "none");
        return [];
      },
    };
    const engine = await makeEngine([source], []);

    await engine.search("whatever", {
      enrich: false,
      cache: false,
      expandQuery: false,
      canonical: { imdbId: "tt0133093", type: "movie", name: "The Matrix", year: 1999 },
    });

    expect(seen).toEqual(["tt0133093"]);
  });
});

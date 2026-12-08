import { describe, expect, it } from "vitest";
import {
  collapseByFilm,
  filmKey,
  interleaveBySource,
} from "../src/services/dedupe-service.js";
import { createResult } from "../src/sources/source-utils.js";

let counter = 0;
function make(title: string, over: { source?: string; seeders?: number; quality?: string } = {}) {
  counter += 1;
  return createResult({
    title,
    source: over.source ?? "yts",
    sourceReliability: 0.9,
    seeders: over.seeders ?? 100,
    sizeBytes: 1_000_000_000,
    quality: over.quality,
    magnetUri: `magnet:?xt=urn:btih:${String(counter).padStart(40, "0")}`,
  });
}

describe("filmKey", () => {
  it("gives the same key to two qualities of one film", () => {
    expect(filmKey("Avengers: Endgame (2019) 2160p bluray")).toBe(
      filmKey("Avengers: Endgame (2019) 1080p web"),
    );
  });

  it("keeps different films apart", () => {
    expect(filmKey("Avengers: Endgame (2019) 2160p")).not.toBe(
      filmKey("Avengers: Infinity War (2018) 2160p"),
    );
  });

  it("ignores release-group and quality noise", () => {
    expect(filmKey("Dune 2021 REMUX HEVC 10bit")).toBe(filmKey("Dune 2021 BluRay x264"));
  });
});

describe("collapseByFilm", () => {
  it("keeps one row per film and prefers the sharpest copy", () => {
    const collapsed = collapseByFilm([
      make("Avengers: Endgame (2019) 720p", { quality: "720p" }),
      make("Avengers: Endgame (2019) 2160p", { quality: "2160p" }),
      make("Avengers: Endgame (2019) 1080p", { quality: "1080p" }),
      make("John Wick (2014) 1080p", { quality: "1080p" }),
    ]);

    expect(collapsed).toHaveLength(2);
    const endgame = collapsed.find((entry) => entry.title.includes("Endgame"));
    expect(endgame?.quality).toBe("2160p");
  });

  it("falls back to the best-seeded copy when quality is equal", () => {
    const collapsed = collapseByFilm([
      make("Dune (2021) 1080p", { quality: "1080p", seeders: 20 }),
      make("Dune (2021) 1080p", { quality: "1080p", seeders: 900 }),
    ]);
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]!.seeders).toBe(900);
  });

  it("never drops a film that appears once", () => {
    const input = [make("A Film (2020) 1080p"), make("Another Film (2021) 1080p")];
    expect(collapseByFilm(input)).toHaveLength(2);
  });
});

describe("interleaveBySource", () => {
  it("gives every source an equal share and keeps each one's order", () => {
    const merged = interleaveBySource([
      make("yts1", { source: "yts" }),
      make("yts2", { source: "yts" }),
      make("yts3", { source: "yts" }),
      make("tpb1", { source: "piratebay" }),
      make("tpb2", { source: "piratebay" }),
    ]);

    // Round-robin: yts, tpb, yts, tpb, yts — never three yts rows in a row.
    expect(merged.map((entry) => entry.title)).toEqual([
      "yts1",
      "tpb1",
      "yts2",
      "tpb2",
      "yts3",
    ]);
  });

  it("handles a single source", () => {
    const merged = interleaveBySource([make("a"), make("b")]);
    expect(merged.map((entry) => entry.title)).toEqual(["a", "b"]);
  });

  it("returns nothing for nothing", () => {
    expect(interleaveBySource([])).toEqual([]);
  });
});

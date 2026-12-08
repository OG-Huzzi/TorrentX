import { describe, expect, it } from "vitest";
import {
  candidateScore,
  catalogTypesFor,
  isConfidentMatch,
} from "../src/core/catalog-service.js";
import type { CatalogTitle } from "../src/sources/cinemeta.js";

function catalogTitle(overrides: Partial<CatalogTitle> = {}): CatalogTitle {
  return { imdbId: "tt1160419", type: "movie", name: "Dune", ...overrides };
}

describe("candidateScore", () => {
  it("scores an exact title match highest", () => {
    expect(candidateScore(catalogTitle(), "dune")).toBe(100);
    expect(candidateScore(catalogTitle({ name: "Dune: Part Two" }), "dune part two")).toBe(100);
  });

  it("scores a title that starts with the query next", () => {
    expect(candidateScore(catalogTitle({ name: "Dune Part Two" }), "dune")).toBe(70);
  });

  it("scores a contained phrase below a prefix match", () => {
    expect(candidateScore(catalogTitle({ name: "The Matrix Reloaded" }), "matrix")).toBe(50);
  });

  it("scores an all-token match lowest", () => {
    expect(candidateScore(catalogTitle({ name: "Dune: Part Two" }), "dune two")).toBe(30);
  });

  it("scores an unrelated title 0", () => {
    expect(candidateScore(catalogTitle(), "interstellar")).toBe(0);
    expect(candidateScore(catalogTitle({ name: "!!!" }), "dune")).toBe(0);
  });

  it("adds the type bonus only when the types match", () => {
    expect(candidateScore(catalogTitle(), "dune", "movie")).toBe(115);
    expect(candidateScore(catalogTitle(), "dune", "series")).toBe(100);
    expect(candidateScore(catalogTitle({ type: "series" }), "dune", "series")).toBe(115);
    expect(candidateScore(catalogTitle({ name: "Dune Part Two" }), "dune", "movie")).toBe(85);
  });
});

describe("isConfidentMatch", () => {
  it("is false for an unrelated title", () => {
    expect(isConfidentMatch(catalogTitle(), "interstellar")).toBe(false);
  });

  it("is true when the query is the title or inside it", () => {
    expect(isConfidentMatch(catalogTitle(), "dune")).toBe(true);
    expect(isConfidentMatch(catalogTitle({ name: "Dune: Part Two" }), "dune part two")).toBe(true);
    expect(isConfidentMatch(catalogTitle({ name: "The Matrix Reloaded" }), "matrix")).toBe(true);
  });
});

describe("catalogTypesFor", () => {
  it("maps a media type onto the catalogue types it can use", () => {
    expect(catalogTypesFor("movie")).toEqual(["movie"]);
    expect(catalogTypesFor("documentary")).toEqual(["movie"]);
    expect(catalogTypesFor("tv")).toEqual(["series"]);
    expect(catalogTypesFor("anime")).toEqual(["series"]);
    expect(catalogTypesFor(undefined)).toEqual(["movie", "series"]);
    expect(catalogTypesFor("other")).toEqual(["movie", "series"]);
    expect(catalogTypesFor("game")).toEqual([]);
    expect(catalogTypesFor("software")).toEqual([]);
  });
});

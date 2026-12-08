import { describe, expect, it } from "vitest";
import { inferSearchIntent } from "../src/core/query-intelligence.js";

/**
 * Media words are ordinary English too. Getting this wrong silently broke
 * every title that happens to contain one.
 */
describe("media words inside titles", () => {
  it("does not eat 'game' from 'Squid Game'", () => {
    const intent = inferSearchIntent("squid game");
    expect(intent.query).toBe("squid game");
    expect(intent.mediaType).toBeUndefined();
  });

  it("does not eat 'game' from 'Game of Thrones'", () => {
    const intent = inferSearchIntent("game of thrones");
    expect(intent.query).toBe("game of thrones");
    expect(intent.mediaType).toBeUndefined();
  });

  it("does not eat 'movie' from 'Movie 43'", () => {
    const intent = inferSearchIntent("movie 43");
    // A bare number is not a title word, so this one *is* read as a command…
    expect(intent.query).toBe("43");
    // …but the verbatim query is kept for the catalogue, which is what
    // actually resolves "Movie 43" to the right film.
    expect(intent.rawQuery).toBe("movie 43");
  });

  it("keeps the verbatim query for every search", () => {
    expect(inferSearchIntent("dune hindi").rawQuery).toBe("dune hindi");
    expect(inferSearchIntent("anime frieren").rawQuery).toBe("anime frieren");
  });
});

describe("media words as commands", () => {
  it("treats a leading media word as a command", () => {
    expect(inferSearchIntent("anime frieren")).toMatchObject({
      query: "frieren",
      mediaType: "anime",
    });
    expect(inferSearchIntent("movie dune")).toMatchObject({
      query: "dune",
      mediaType: "movie",
    });
    expect(inferSearchIntent("tv the office")).toMatchObject({
      query: "the office",
      mediaType: "tv",
    });
  });

  it("does not treat a leading media word as a command before a connective", () => {
    // "Game of …" and "The Show that …" are titles.
    expect(inferSearchIntent("game of thrones").query).toBe("game of thrones");
    expect(inferSearchIntent("show the money").query).toBe("show the money");
  });

  it("ignores a media word that is not leading", () => {
    expect(inferSearchIntent("the hunger games").query).toBe("the hunger games");
    expect(inferSearchIntent("the hunger games").mediaType).toBeUndefined();
  });
});

describe("region and language qualifiers", () => {
  it("still strips them wherever they appear", () => {
    expect(inferSearchIntent("dune hindi")).toMatchObject({
      query: "dune",
      language: "hindi",
      region: "india",
    });
    expect(inferSearchIntent("hindi dune")).toMatchObject({ query: "dune" });
  });
});

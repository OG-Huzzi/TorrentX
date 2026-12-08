import { describe, expect, it } from "vitest";
import { mapMeta } from "../src/sources/cinemeta.js";

/** A complete Cinemeta record, as served by /meta/movie/tt1160419.json. */
const FULL_META = {
  id: "tt1160419",
  imdb_id: "tt1160419",
  type: "movie",
  name: "Dune",
  releaseInfo: "2021",
  year: "2021",
  poster: "https://images.metahub.space/poster/medium/tt1160419/img",
  background: "https://images.metahub.space/background/medium/tt1160419/img",
  imdbRating: "8.0",
  genre: ["Action", "Adventure", "Drama"],
  description: "Paul Atreides unites with the Fremen.",
  runtime: "155 min",
  popularity: 9123,
};

describe("cinemeta mapMeta", () => {
  it("maps a full catalogue record onto a CatalogTitle", () => {
    expect(mapMeta(FULL_META, "series")).toEqual({
      imdbId: "tt1160419",
      type: "movie",
      name: "Dune",
      year: 2021,
      posterUrl: "https://images.metahub.space/poster/medium/tt1160419/img",
      backgroundUrl: "https://images.metahub.space/background/medium/tt1160419/img",
      rating: 8,
      genres: ["Action", "Adventure", "Drama"],
      overview: "Paul Atreides unites with the Fremen.",
      runtimeMinutes: 155,
      releaseInfo: "2021",
      popularity: 9123,
    });
  });

  it("rejects entries without a tt-prefixed IMDb id", () => {
    expect(mapMeta({ id: "nm1234567", name: "Some Person" }, "movie")).toBeUndefined();
    expect(mapMeta({ name: "No id at all" }, "movie")).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt", name: "No digits" }, "movie")).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt12x", name: "Not numeric" }, "movie")).toBeUndefined();
  });

  it("rejects entries without a name", () => {
    expect(mapMeta({ imdb_id: "tt1" }, "movie")).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt1", name: "" }, "movie")).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt1", name: "   " }, "movie")).toBeUndefined();
  });

  it("prefers imdb_id over id", () => {
    expect(mapMeta({ id: "tt111", imdb_id: "tt222", name: "Dune" }, "movie")?.imdbId).toBe("tt222");
    expect(mapMeta({ id: "tt111", name: "Dune" }, "movie")?.imdbId).toBe("tt111");
  });

  it("parses the year out of releaseInfo when year is absent", () => {
    const title = mapMeta({ imdb_id: "tt1", name: "Some Show", releaseInfo: "2008-2013" }, "series");
    expect(title?.year).toBe(2008);
    expect(title?.releaseInfo).toBe("2008-2013");
  });

  it("prefers the explicit year over releaseInfo", () => {
    const title = mapMeta({ imdb_id: "tt1", name: "Some Film", year: "1999", releaseInfo: "2000" }, "movie");
    expect(title?.year).toBe(1999);
  });

  it("parses a runtime given in minutes", () => {
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", runtime: "155 min" }, "movie")?.runtimeMinutes).toBe(155);
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", runtime: "unknown" }, "movie")?.runtimeMinutes).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt1", name: "Dune" }, "movie")?.runtimeMinutes).toBeUndefined();
  });

  it("treats a non-finite or zero rating as absent", () => {
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", imdbRating: "N/A" }, "movie")?.rating).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", imdbRating: "abc" }, "movie")?.rating).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", imdbRating: "0" }, "movie")?.rating).toBeUndefined();
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", imdbRating: "7.5" }, "movie")?.rating).toBe(7.5);
  });

  it("infers the type from fallbackType when the record has none", () => {
    expect(mapMeta({ imdb_id: "tt1", name: "Thing" }, "series")?.type).toBe("series");
    expect(mapMeta({ imdb_id: "tt1", name: "Thing" }, "movie")?.type).toBe("movie");
    expect(mapMeta({ imdb_id: "tt1", name: "Thing", type: "weird" }, "series")?.type).toBe("series");
    expect(mapMeta({ imdb_id: "tt1", name: "Thing", type: "movie" }, "series")?.type).toBe("movie");
  });

  it("prefers genre over genres", () => {
    expect(
      mapMeta({ imdb_id: "tt1", name: "Dune", genre: ["Drama"], genres: ["Comedy"] }, "movie")?.genres,
    ).toEqual(["Drama"]);
    expect(mapMeta({ imdb_id: "tt1", name: "Dune", genres: ["Comedy"] }, "movie")?.genres).toEqual([
      "Comedy",
    ]);
  });
});

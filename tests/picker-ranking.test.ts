import { describe, expect, it } from "vitest";
import { rankForPicker } from "../src/core/catalog-service.js";
import type { CatalogTitle } from "../src/sources/cinemeta.js";

const title = (over: Partial<CatalogTitle>): CatalogTitle => ({
  imdbId: "tt0000001",
  type: "movie",
  name: "X",
  ...over,
});

describe("rankForPicker", () => {
  it("puts an exact title match above a prefix match", () => {
    const ranked = rankForPicker(
      [title({ name: "Dune: Part Two", popularity: 90 }), title({ name: "Dune", popularity: 10 })],
      "dune",
    );
    expect(ranked[0]!.name).toBe("Dune");
  });

  it("breaks ties by popularity, so the work people mean comes first", () => {
    const ranked = rankForPicker(
      [
        title({ name: "The Last of Us", year: 2016, popularity: 1 }),
        title({ name: "The Last of Us", year: 2023, popularity: 500 }),
      ],
      "the last of us",
    );
    expect(ranked[0]!.year).toBe(2023);
  });

  it("keeps catalogue order when nothing distinguishes the entries", () => {
    const ranked = rankForPicker(
      [title({ name: "Alpha" }), title({ name: "Beta" })],
      "gamma",
    );
    expect(ranked.map((entry) => entry.name)).toEqual(["Alpha", "Beta"]);
  });
});

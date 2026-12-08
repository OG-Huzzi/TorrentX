import { render } from "ink-testing-library";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ReleasePicker, SeasonPicker, TitlePicker } from "../src/ui/movie-mode.js";
import { pickReleaseTiers } from "../src/services/release-tiers.js";
import { pickSeasonChoices } from "../src/services/season-choices.js";
import { createResult } from "../src/sources/source-utils.js";
import type { CatalogTitle } from "../src/sources/cinemeta.js";

let counter = 0;
function release(title: string, over: { seeders?: number; sizeBytes?: number; quality?: string } = {}) {
  counter += 1;
  return createResult({
    title,
    source: "limetorrents",
    sourceReliability: 0.8,
    seeders: over.seeders ?? 500,
    sizeBytes: over.sizeBytes ?? 3_000_000_000,
    quality: over.quality ?? "1080p",
    magnetUri: `magnet:?xt=urn:btih:${String(counter).padStart(40, "0")}`,
  });
}

const FILM: CatalogTitle = { imdbId: "tt1160419", type: "movie", name: "Dune", year: 2021, rating: 8 };

function widest(frame: string): number {
  return Math.max(...frame.split("\n").map((line) => line.length));
}

describe("pickers stay inside their width", () => {
  it("release picker never draws wider than the width it is given", () => {
    const tiers = pickReleaseTiers([
      release("Dune (2021) 2160p BluRay x265", { quality: "2160p", sizeBytes: 7e9 }),
      release("Dune (2021) 1080p WEB-DL x264"),
      release("Dune (2021) 720p HDRip", { quality: "720p", sizeBytes: 9e8 }),
    ]);

    for (const width of [44, 56, 72]) {
      const app = render(
        createElement(ReleasePicker, {
          title: FILM,
          tiers,
          releaseCount: 100,
          selectedIndex: 0,
          loading: false,
          width,
          rows: 24,
        }),
      );
      const frame = app.lastFrame() ?? "";
      expect(widest(frame), `width ${width}`).toBeLessThanOrEqual(width);
      app.unmount();
    }
  });

  it("season picker never draws wider than the width it is given", () => {
    const seasons = pickSeasonChoices([
      release("Show S01 1080p", { sizeBytes: 20e9 }),
      release("Show S02 1080p", { sizeBytes: 21e9 }),
      release("Show S03 1080p", { sizeBytes: 22e9 }),
    ]);

    for (const width of [44, 56, 72]) {
      const app = render(
        createElement(SeasonPicker, {
          title: { imdbId: "tt0386676", type: "series", name: "The Office", year: 2005 },
          seasons,
          releaseCount: 100,
          selectedIndex: 0,
          loading: false,
          width,
        }),
      );
      const frame = app.lastFrame() ?? "";
      expect(widest(frame), `width ${width}`).toBeLessThanOrEqual(width);
      app.unmount();
    }
  });

  it("title picker never draws wider than the width it is given", () => {
    const titles: CatalogTitle[] = [
      { imdbId: "tt1", type: "movie", name: "Dune", year: 2021, rating: 8, genres: ["Action", "Adventure"] },
      { imdbId: "tt2", type: "series", name: "A Very Long Television Series Name Indeed", year: 2019 },
    ];

    for (const width of [44, 56, 72]) {
      const app = render(
        createElement(TitlePicker, {
          titles,
          selectedIndex: 0,
          loading: false,
          width,
          rows: 24,
        }),
      );
      const frame = app.lastFrame() ?? "";
      expect(widest(frame), `width ${width}`).toBeLessThanOrEqual(width);
      app.unmount();
    }
  });
});

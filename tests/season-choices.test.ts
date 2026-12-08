import { describe, expect, it } from "vitest";
import {
  bestFirst,
  isSuspectPack,
  pickSeasonChoices,
} from "../src/services/season-choices.js";
import { createResult } from "../src/sources/source-utils.js";

let counter = 0;
function release(title: string, over: { seeders?: number; sizeBytes?: number; quality?: string } = {}) {
  counter += 1;
  return createResult({
    title,
    source: "demo",
    sourceReliability: 0.9,
    seeders: over.seeders ?? 100,
    sizeBytes: over.sizeBytes ?? 5_000_000_000,
    quality: over.quality,
    magnetUri: `magnet:?xt=urn:btih:${String(counter).padStart(40, "0")}`,
  });
}

describe("pickSeasonChoices", () => {
  it("gives every season its own row, so a 9-season show is fully reachable", () => {
    const choices = pickSeasonChoices([
      release("Show S01 1080p", { sizeBytes: 20_000_000_000 }),
      release("Show S02 1080p", { sizeBytes: 21_000_000_000 }),
      release("Show S03 1080p", { sizeBytes: 22_000_000_000 }),
      release("Show S04 1080p", { sizeBytes: 23_000_000_000 }),
      release("Show S05 1080p", { sizeBytes: 24_000_000_000 }),
      release("Show S06 1080p", { sizeBytes: 25_000_000_000 }),
      release("Show S07 1080p", { sizeBytes: 26_000_000_000 }),
      release("Show S08 1080p", { sizeBytes: 27_000_000_000 }),
      release("Show S09 1080p", { sizeBytes: 28_000_000_000 }),
    ]);

    expect(choices.map((choice) => choice.label)).toEqual([
      "Season 1",
      "Season 2",
      "Season 3",
      "Season 4",
      "Season 5",
      "Season 6",
      "Season 7",
      "Season 8",
      "Season 9",
    ]);
  });

  it("offers the complete-series pack first when one exists", () => {
    const choices = pickSeasonChoices([
      release("Show The Complete Series 1080p", { sizeBytes: 200_000_000_000 }),
      release("Show S01 1080p", { sizeBytes: 20_000_000_000 }),
    ]);
    expect(choices[0]!.label).toBe("All seasons");
    expect(choices[0]!.order).toBe(-1);
  });

  it("never offers a lone episode as a season when a pack exists", () => {
    const choices = pickSeasonChoices([
      release("Show S01E05 1080p", { seeders: 900, sizeBytes: 2_000_000_000 }),
      release("Show S01 1080p", { seeders: 100, sizeBytes: 20_000_000_000 }),
    ]);
    const season = choices.find((choice) => choice.label === "Season 1");
    expect(season?.result.title).toBe("Show S01 1080p");
    expect(season?.episode).toBe(false);
  });

  it("falls back to an episode when a season has no pack at all", () => {
    const choices = pickSeasonChoices([
      release("Show S02E03 1080p", { seeders: 500, sizeBytes: 2_000_000_000 }),
    ]);
    expect(choices[0]!.episode).toBe(true);
    expect(choices[0]!.label).toContain("S02E03");
  });

  it("flags a 'season pack' too small to be a season", () => {
    const choices = pickSeasonChoices([
      release("Show S04 1080p", { sizeBytes: 671_000_000 }),
      release("Show S05 1080p", { sizeBytes: 20_000_000_000 }),
    ]);
    const s4 = choices.find((choice) => choice.label === "Season 4");
    const s5 = choices.find((choice) => choice.label === "Season 5");
    expect(s4?.suspect).toBe(true);
    expect(s5?.suspect).toBe(false);
  });

  it("ignores releases that cannot be downloaded", () => {
    const noLink = createResult({
      title: "Show S01 1080p",
      source: "demo",
      sourceReliability: 0.9,
      seeders: 100,
      sizeBytes: 20_000_000_000,
    });
    expect(pickSeasonChoices([noLink])).toEqual([]);
  });

  it("names a complete-series release as 'All seasons'", () => {
    const choices = pickSeasonChoices([
      release("Show The Complete Series 1080p", { sizeBytes: 90_000_000_000 }),
    ]);
    expect(choices).toHaveLength(1);
    expect(choices[0]!.label).toBe("All seasons");
  });

  it("falls back to a generic row when nothing is numbered", () => {
    const choices = pickSeasonChoices([release("Show 1080p", { sizeBytes: 90_000_000_000 })]);
    expect(choices).toHaveLength(1);
    expect(choices[0]!.label).toBe("All releases");
  });
});

describe("bestFirst", () => {
  it("prefers a real season pack over a mislabelled small one", () => {
    const big = release("Show S01 1080p", { sizeBytes: 20_000_000_000 });
    const small = release("Show S01 1080p", { sizeBytes: 600_000_000 });
    expect([small, big].sort(bestFirst)[0]).toBe(big);
  });

  it("prefers the sharper quality among real packs", () => {
    const uhd = release("Show S01 2160p", { sizeBytes: 60_000_000_000, quality: "2160p" });
    const hd = release("Show S01 1080p", { sizeBytes: 20_000_000_000, quality: "1080p" });
    expect([hd, uhd].sort(bestFirst)[0]).toBe(uhd);
  });

  it("falls back to seeders when everything else ties", () => {
    const busy = release("Show S01 1080p", { sizeBytes: 20_000_000_000, seeders: 900 });
    const quiet = release("Show S01 1080p", { sizeBytes: 20_000_000_000, seeders: 10 });
    expect([quiet, busy].sort(bestFirst)[0]).toBe(busy);
  });
});

describe("isSuspectPack", () => {
  it("is true only for an implausibly small season pack", () => {
    expect(isSuspectPack(release("Show S04 1080p", { sizeBytes: 500_000_000 }))).toBe(true);
    expect(isSuspectPack(release("Show S04 1080p", { sizeBytes: 20_000_000_000 }))).toBe(false);
    // An episode is not a "pack", so it is never suspect.
    expect(isSuspectPack(release("Show S04E01 1080p", { sizeBytes: 500_000_000 }))).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { pickReleaseTiers, describeRelease, prettyQuality } from "../src/services/release-tiers.js";
import type { SearchResult } from "../src/types/search.js";

let counter = 0;

function release(overrides: Partial<SearchResult> = {}): SearchResult {
  counter += 1;
  return {
    id: `r${counter}`,
    title: "Dune (2021)",
    source: "demo",
    sourceReliability: 0.9,
    seeders: 100,
    leechers: 10,
    trusted: true,
    score: 0,
    magnetUri: `magnet:?xt=urn:btih:${String(counter).padStart(40, "0")}`,
    sizeBytes: 3_000_000_000,
    quality: "1080p",
    ...overrides,
  };
}

/** Build a release, then drop a field entirely (exactOptionalPropertyTypes). */
function without(field: keyof SearchResult): SearchResult {
  const result = release();
  delete (result as unknown as Record<string, unknown>)[field];
  return result;
}

describe("pickReleaseTiers", () => {
  it("offers the sharpest, the best-seeded and the smallest copy", () => {
    const tiers = pickReleaseTiers([
      release({ quality: "2160p", seeders: 50, sizeBytes: 8_000_000_000 }),
      release({ quality: "1080p", seeders: 900, sizeBytes: 3_000_000_000 }),
      release({ quality: "720p", seeders: 40, sizeBytes: 900_000_000 }),
    ]);

    expect(tiers.map((tier) => tier.id)).toEqual(["best", "good", "small"]);
    expect(tiers[0]!.result.quality).toBe("2160p");
    expect(tiers[1]!.result.seeders).toBe(900);
    expect(tiers[2]!.result.quality).toBe("720p");
  });

  it("never repeats a release across tiers", () => {
    const only = release({ quality: "1080p", seeders: 100 });
    const tiers = pickReleaseTiers([only]);
    expect(tiers).toHaveLength(1);
    expect(tiers[0]!.id).toBe("best");
  });

  it("refuses files too small to be a whole film", () => {
    const tiers = pickReleaseTiers([
      release({ quality: "1080p", seeders: 900, sizeBytes: 972 * 1024 }),
      release({ quality: "1080p", seeders: 20, sizeBytes: 2_000_000_000 }),
    ]);
    expect(tiers.every((tier) => (tier.result.sizeBytes ?? 0) > 50 * 1024 * 1024)).toBe(true);
    expect(tiers.some((tier) => tier.result.sizeBytes === 972 * 1024)).toBe(false);
  });

  it("drops cinema recordings from every tier", () => {
    const tiers = pickReleaseTiers([
      release({ quality: "CAM", seeders: 5_000, sizeBytes: 1_200_000_000 }),
      release({ quality: "1080p", seeders: 20, sizeBytes: 3_000_000_000 }),
    ]);
    expect(tiers.map((tier) => tier.result.quality)).toEqual(["1080p"]);
  });

  it("requires a magnet or torrent URL, because a details page cannot download", () => {
    const pageOnly = release({ detailsUrl: "https://example/x" });
    delete (pageOnly as unknown as Record<string, unknown>).magnetUri;
    expect(pickReleaseTiers([pageOnly])).toEqual([]);
  });

  it("accepts a .torrent URL when there is no magnet", () => {
    const torrentOnly = release({ torrentUrl: "https://example/x.torrent" });
    delete (torrentOnly as unknown as Record<string, unknown>).magnetUri;
    const tiers = pickReleaseTiers([torrentOnly]);
    expect(tiers).toHaveLength(1);
  });

  it("ignores releases without a size, which cannot be judged as a whole film", () => {
    expect(pickReleaseTiers([without("sizeBytes")])).toEqual([]);
  });

  it("prefers a named quality for SMALL over an unlabelled file of similar size", () => {
    const unlabelled = release({ seeders: 100, sizeBytes: 245_000_000 });
    delete (unlabelled as unknown as Record<string, unknown>).quality;

    const tiers = pickReleaseTiers([
      release({ quality: "2160p", seeders: 100, sizeBytes: 8_000_000_000 }),
      release({ quality: "1080p", seeders: 100, sizeBytes: 3_000_000_000 }),
      unlabelled,
      release({ quality: "720p", seeders: 30, sizeBytes: 700_000_000 }),
    ]);
    const small = tiers.find((tier) => tier.id === "small");
    expect(small?.result.quality).toBe("720p");
  });

  it("falls back to dead swarms only when nothing healthy exists", () => {
    const tiers = pickReleaseTiers([
      release({ quality: "1080p", seeders: 0, sizeBytes: 3_000_000_000 }),
    ]);
    expect(tiers).toHaveLength(1);
  });

  it("prefers a sensibly sized copy over a huge remux for BEST", () => {
    const tiers = pickReleaseTiers([
      release({ quality: "2160p", seeders: 80, sizeBytes: 29_000_000_000 }),
      release({ quality: "1080p", seeders: 200, sizeBytes: 3_000_000_000 }),
    ]);
    expect(tiers[0]!.result.sizeBytes).toBe(3_000_000_000);
  });

  it("skips multi-movie compilation packs when single-film releases exist", () => {
    const tiers = pickReleaseTiers([
      release({
        title: "White Christmas (1954) Christmas Movies and Specials (100 videos 126GB)",
        quality: "1080p",
        seeders: 259,
        sizeBytes: 1_870_000_000,
      }),
      release({
        title: "White Christmas (1954) [BluRay] (1080p)",
        quality: "1080p",
        seeders: 133,
        sizeBytes: 1_890_000_000,
      }),
    ]);

    expect(tiers).toHaveLength(1);
    expect(tiers[0]!.result.title).toContain("[BluRay]");
  });
});

describe("pickReleaseTiers for a series", () => {
  it("offers whole seasons instead of a single episode", () => {
    const tiers = pickReleaseTiers(
      [
        release({ title: "The.Last.of.Us.S01E05.1080p", quality: "1080p", seeders: 900, sizeBytes: 2_000_000_000 }),
        release({ title: "The.Last.of.Us.S01.1080p", quality: "1080p", seeders: 300, sizeBytes: 20_000_000_000 }),
        release({ title: "The.Last.of.Us.S02.2160p", quality: "2160p", seeders: 100, sizeBytes: 8_000_000_000 }),
        release({ title: "The.Last.of.Us.S03.1080p", quality: "1080p", seeders: 60, sizeBytes: 5_000_000_000 }),
      ],
      { series: true },
    );

    expect(tiers).toHaveLength(3);
    expect(tiers.map((tier) => tier.scope)).toEqual(["S02", "S01", "S03"]);
    // No tier may be a lone episode while a season pack exists.
    expect(tiers.every((tier) => !tier.result.title.includes("E05"))).toBe(true);
  });

  it("falls back to episodes when no season pack exists, and says so", () => {
    const tiers = pickReleaseTiers(
      [
        release({ title: "Show.S01E01.1080p", quality: "1080p", seeders: 500, sizeBytes: 1_500_000_000 }),
        release({ title: "Show.S01E02.1080p", quality: "1080p", seeders: 400, sizeBytes: 1_400_000_000 }),
      ],
      { series: true },
    );
    expect(tiers.length).toBeGreaterThan(0);
    expect(tiers[0]!.scope).toMatch(/^S01E0\d$/);
  });

  it("leaves film tiers unscoped", () => {
    const tiers = pickReleaseTiers([
      release({ title: "Dune (2021) 1080p", quality: "1080p", seeders: 500, sizeBytes: 3_000_000_000 }),
    ]);
    expect(tiers[0]!.scope).toBeUndefined();
  });
});

describe("describeRelease", () => {
  it("summarises quality, size, seeds and source on one line", () => {
    const summary = describeRelease(
      release({ quality: "2160p", seeders: 42, sizeBytes: 7_000_000_000, source: "yts" }),
    );
    expect(summary).toContain("4K");
    expect(summary).toContain("7.0 GB");
    expect(summary).toContain("42 seeds");
    expect(summary).toContain("YTS");
  });

  it("shows an em dash when the quality is unknown", () => {
    expect(prettyQuality(undefined)).toBe("—");
    expect(prettyQuality("CAM")).toBe("CAM (cinema)");
  });
});

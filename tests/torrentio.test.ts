import { describe, expect, it } from "vitest";
import type { CatalogTitle } from "../src/sources/cinemeta.js";
import {
  mapTorrentioStreams,
  normalizeTorrentioQuality,
  parseTorrentioStream,
} from "../src/sources/torrentio.js";

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);
const HASH_C = "c".repeat(40);
const HASH_D = "d".repeat(40);

const DUNE: CatalogTitle = { imdbId: "tt1160419", type: "movie", name: "Dune", year: 2021 };
const SHOW: CatalogTitle = { imdbId: "tt0386676", type: "series", name: "The Office" };

describe("torrentio stream parser", () => {
  it("reads seeders, size, provider and quality from a real stream", () => {
    const parsed = parseTorrentioStream({
      title: "Dune 2021 2160p WEBRip\n👤 499 💾 6.93 GB ⚙️ YTS",
      name: "Torrentio\n4k HDR",
    });

    expect(parsed.seeders).toBe(499);
    expect(parsed.sizeBytes).toBe(6_930_000_000);
    expect(parsed.provider).toBe("YTS");
    expect(parsed.quality).toBe("2160p");
  });

  it("keeps the release name when the stream has no stats line", () => {
    expect(
      parseTorrentioStream({ title: "Dune 2021 2160p WEBRip", name: "Torrentio\n4k HDR" }),
    ).toEqual({ name: "Dune 2021 2160p WEBRip", seeders: 0, quality: "2160p" });
  });

  it("falls back to the behaviour-hint filename when no name line exists", () => {
    const parsed = parseTorrentioStream({
      title: "👤 12 💾 1.5 GB ⚙️ YTS",
      behaviorHints: { filename: "Dune.2021.2160p.WEBRip.x265" },
    });

    expect(parsed.name).toBe("Dune.2021.2160p.WEBRip.x265");
    expect(parsed.seeders).toBe(12);
    expect(parsed.sizeBytes).toBe(1_500_000_000);
  });

  // Regression: stripControlChars() used to run before the title was split on
  // "\n", collapsing every line into one. The release name was always lost
  // (it silently became ""), a trailing flags line was folded into the name,
  // and the provider regex swallowed the flags ("YTS  /") so genuine YTS
  // releases were marked untrusted.
  it("keeps the release name when the title has several lines", () => {
    const withStats = parseTorrentioStream({
      title: "Dune 2021 2160p WEBRip\n👤 499 💾 6.93 GB ⚙️ YTS",
      name: "Torrentio\n4k HDR",
    });
    expect(withStats.name).toBe("Dune 2021 2160p WEBRip");
    expect(withStats.provider).toBe("YTS");
    expect(withStats.seeders).toBe(499);
    expect(withStats.sizeBytes).toBe(6_930_000_000);

    const flagsOnly = parseTorrentioStream({ title: "Dune 2021 2160p WEBRip\n🇬🇧 / 🇷🇺" });
    // The flags line must not become the name.
    expect(flagsOnly.name).toBe("Dune 2021 2160p WEBRip");
  });
});

describe("normalizeTorrentioQuality", () => {
  it("maps the quality buckets Torrentio reports onto canonical values", () => {
    const cases: ReadonlyArray<readonly [string, string | undefined]> = [
      ["4k HDR", "2160p"],
      ["1080p", "1080p"],
      ["720p", "720p"],
      ["CAM", "CAM"],
      ["SCR", "SCR"],
      ["TS", "TS"],
      ["SD", "480p"],
      ["unknown", undefined],
      ["", undefined],
    ];

    for (const [input, expected] of cases) {
      expect(normalizeTorrentioQuality(input), input).toBe(expected);
    }
  });
});

describe("mapTorrentioStreams", () => {
  it("dedupes streams that share an info hash", () => {
    const results = mapTorrentioStreams(
      [
        { infoHash: HASH_A, title: "Dune 2021 2160p WEBRip\n👤 499 💾 6.93 GB ⚙️ YTS" },
        {
          infoHash: HASH_A.toUpperCase(),
          fileIdx: 1,
          title: "Dune 2021 2160p WEBRip\n👤 499 💾 6.93 GB ⚙️ YTS",
        },
        { infoHash: HASH_B, title: "Dune 2021 1080p WEB-DL\n👤 42 💾 2 GB ⚙️ YTS" },
      ],
      DUNE,
      10,
    );

    expect(results).toHaveLength(2);
    expect(results.map((result) => result.sourceId)).toEqual([HASH_A, HASH_B]);
  });

  it("skips streams without a usable info hash", () => {
    const results = mapTorrentioStreams(
      [
        { title: "No hash at all" },
        { infoHash: "xyz", title: "Too short" },
        { infoHash: "a".repeat(39), title: "39 hex chars" },
        { infoHash: "g".repeat(40), title: "Not hexadecimal" },
      ],
      DUNE,
      10,
    );

    expect(results).toEqual([]);
  });

  it("respects the limit", () => {
    const streams = [HASH_A, HASH_B, HASH_C].map((infoHash) => ({
      infoHash,
      title: "Dune 2021 1080p WEB-DL",
    }));

    expect(mapTorrentioStreams(streams, DUNE, 2)).toHaveLength(2);
    expect(mapTorrentioStreams(streams, DUNE, 1)).toHaveLength(1);
  });

  it("builds a magnet and maps the title type onto mediaType", () => {
    const movieResults = mapTorrentioStreams(
      [
        {
          infoHash: HASH_A,
          title: "Dune 2021 2160p WEBRip\n👤 499 💾 6.93 GB ⚙️ YTS",
          name: "Torrentio\n4k HDR",
        },
      ],
      DUNE,
      10,
    );

    expect(movieResults[0]).toMatchObject({
      source: "torrentio",
      sourceId: HASH_A,
      seeders: 499,
      leechers: 0,
      sizeBytes: 6_930_000_000,
      quality: "2160p",
      mediaType: "movie",
      trusted: true,
    });
    expect(movieResults[0]?.magnetUri).toContain(`magnet:?xt=urn:btih:${HASH_A}`);
    expect(movieResults[0]?.magnetUri).toContain("dn=");

    const seriesResults = mapTorrentioStreams(
      [{ infoHash: HASH_B, title: "The Office S01E01 1080p\n👤 10 💾 1 GB ⚙️ YTS" }],
      SHOW,
      10,
    );
    expect(seriesResults[0]?.mediaType).toBe("tv");
  });

  it("marks providers in the trusted set and flags the rest", () => {
    const [trusted, unknown, pirateBay, noProvider] = mapTorrentioStreams(
      [
        { infoHash: HASH_A, title: "Dune 2160p\n👤 1 💾 1 GB ⚙️ YTS" },
        { infoHash: HASH_B, title: "Dune 1080p\n👤 1 💾 1 GB ⚙️ SomeRandomSite" },
        { infoHash: HASH_C, title: "Dune 720p\n👤 1 💾 1 GB ⚙️ ThePirateBay" },
        { infoHash: HASH_D, title: "Dune 480p\n👤 1 💾 1 GB" },
      ],
      DUNE,
      10,
    );

    expect(trusted?.trusted).toBe(true);
    expect(unknown?.trusted).toBe(false);
    expect(pirateBay?.trusted).toBe(true);
    // No provider named at all: Torrentio aggregates live swarms, so it stays trusted.
    expect(noProvider?.trusted).toBe(true);
  });

  it("does not prepend the movie title onto multi-work compilation packs", () => {
    const whiteChristmas: CatalogTitle = {
      imdbId: "tt0047673",
      type: "movie",
      name: "White Christmas",
      year: 1954,
    };
    const [pack] = mapTorrentioStreams(
      [
        {
          infoHash: HASH_A,
          title:
            "Christmas Movies and Specials with High IMDB Ratings (100 videos 126GB) tXG\n👤 259 💾 1.87 GB ⚙️ ThePirateBay",
          name: "Torrentio\n1080p",
        },
      ],
      whiteChristmas,
      10,
    );

    expect(pack?.title).not.toContain("White Christmas");
    expect(pack?.title).toContain("100 videos");
  });
});

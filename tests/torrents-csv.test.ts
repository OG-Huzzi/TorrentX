import { describe, expect, it } from "vitest";
import { mapTorrentsCsvResults } from "../src/sources/torrents-csv.js";

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);

/** Trimmed /service/search payload: real rows, a duplicate and two junk rows. */
const PAYLOAD = {
  torrents: [
    {
      infohash: HASH_A.toUpperCase(),
      name: "Some Movie 2024 1080p",
      size_bytes: 2_000_000_000,
      created_unix: 1_700_000_000,
      seeders: 120,
      leechers: 8,
    },
    {
      infohash: HASH_A,
      name: "Some Movie 2024 1080p (duplicate)",
      size_bytes: 2_000_000_000,
      created_unix: 1_700_000_000,
      seeders: 120,
      leechers: 8,
    },
    { infohash: "not-a-hash", name: "Broken hash" },
    { infohash: "c".repeat(40), name: "   " },
    {
      infohash: HASH_B,
      name: "Other Release 720p",
      size_bytes: 700_000_000,
      created_unix: 0,
      seeders: 5,
      leechers: 1,
    },
  ],
};

describe("mapTorrentsCsvResults", () => {
  it("maps rows with swarm counts, size and upload date", () => {
    const results = mapTorrentsCsvResults(PAYLOAD, 10);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      title: "Some Movie 2024 1080p",
      source: "torrents-csv",
      sourceId: HASH_A,
      sizeBytes: 2_000_000_000,
      seeders: 120,
      leechers: 8,
      uploadedAt: new Date(1_700_000_000 * 1000).toISOString(),
    });
    expect(results[0]?.magnetUri).toContain(`urn:btih:${HASH_A}`);
  });

  it("omits bogus epoch-0 dates instead of emitting 1970", () => {
    const results = mapTorrentsCsvResults(PAYLOAD, 10);

    expect(results[1]).toMatchObject({
      title: "Other Release 720p",
      seeders: 5,
      leechers: 1,
      sizeBytes: 700_000_000,
    });
    expect(results[1]?.uploadedAt).toBeUndefined();
  });

  it("skips invalid hashes and nameless rows", () => {
    expect(
      mapTorrentsCsvResults(
        {
          torrents: [
            { infohash: "not-a-hash", name: "Broken hash" },
            { infohash: "d".repeat(39), name: "Too short" },
            { infohash: "e".repeat(40), name: "   " },
            { name: "No hash at all" },
          ],
        },
        10,
      ),
    ).toEqual([]);
  });

  it("respects the limit", () => {
    expect(mapTorrentsCsvResults(PAYLOAD, 1)).toHaveLength(1);
  });

  it("handles an empty payload", () => {
    expect(mapTorrentsCsvResults({}, 10)).toEqual([]);
    expect(mapTorrentsCsvResults({ torrents: [] }, 10)).toEqual([]);
  });
});

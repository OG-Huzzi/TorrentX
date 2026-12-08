import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ageToIso, mapBtdigRows, parseBtdigPage } from "../src/sources/btdig.js";

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);
const DAY = 86_400_000;
/** Frozen "now" so relative ages produce fixed timestamps. */
const NOW = Date.parse("2026-01-01T00:00:00.000Z");

// Trimmed from a real btdig.com/search page: one .one_result block per hit,
// with the info hash in the name link, a size span, an age span and a magnet.
const HTML = `<html><body>
  <div class="one_result">
    <div class="torrent_name"><a href="https://btdig.com/${HASH_A}/some-movie-2024">Some Movie <b>2024</b> &amp; More</a></div>
    <div><span class="torrent_size">4.25 GB</span></div>
    <div><span class="torrent_age">10년 전 발견</span></div>
    <a href="magnet:?xt=urn:btih:${HASH_A}&amp;dn=Some+Movie">magnet</a>
  </div>
  <div class="one_result">
    <div class="torrent_name"><a href="https://btdig.com/${HASH_B.toUpperCase()}/other-show-s01">Other Show S01</a></div>
    <div><span class="torrent_size">800 MB</span></div>
    <div><span class="torrent_age">3 days ago</span></div>
  </div>
</body></html>`;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("btdig page parser", () => {
  it("extracts hash, decoded name, size, age and magnet from each row", () => {
    const rows = parseBtdigPage(HTML, 10);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      infoHash: HASH_A,
      name: "Some Movie 2024 & More",
      sizeBytes: 4_250_000_000,
      uploadedAt: new Date(NOW - 3650 * DAY).toISOString(),
      magnetUri: `magnet:?xt=urn:btih:${HASH_A}&dn=Some+Movie`,
    });
    expect(rows[1]).toEqual({
      infoHash: HASH_B,
      name: "Other Show S01",
      sizeBytes: 800_000_000,
      uploadedAt: new Date(NOW - 3 * DAY).toISOString(),
    });
  });

  it("respects the limit", () => {
    expect(parseBtdigPage(HTML, 1)).toHaveLength(1);
    expect(parseBtdigPage(HTML, 0)).toEqual([]);
  });

  it("returns nothing for a page without result rows", () => {
    expect(parseBtdigPage("<html><body>captcha</body></html>", 10)).toEqual([]);
  });

  it("skips rows without a hash in the name link or without a name", () => {
    const broken = `<html><body>
      <div class="one_result">
        <div class="torrent_name"><a href="https://btdig.com/not-a-hash/slug">No hash here</a></div>
      </div>
      <div class="one_result">
        <div class="torrent_name"><a href="https://btdig.com/${HASH_A}/slug"><b></b></a></div>
      </div>
    </body></html>`;

    expect(parseBtdigPage(broken, 10)).toEqual([]);
  });
});

describe("ageToIso", () => {
  it("understands Korean age units", () => {
    expect(ageToIso("10년 전 발견", NOW)).toBe("2016-01-04T00:00:00.000Z");
    expect(ageToIso("3개월 전", NOW)).toBe("2025-10-03T00:00:00.000Z");
    expect(ageToIso("5일 전", NOW)).toBe("2025-12-27T00:00:00.000Z");
    expect(ageToIso("2시간 전", NOW)).toBe("2025-12-31T22:00:00.000Z");
    expect(ageToIso("30분 전", NOW)).toBe("2025-12-31T23:30:00.000Z");
  });

  it("understands English age units", () => {
    expect(ageToIso("3 days ago", NOW)).toBe("2025-12-29T00:00:00.000Z");
    expect(ageToIso("2 years ago", NOW)).toBe("2024-01-02T00:00:00.000Z");
    expect(ageToIso("1 month ago", NOW)).toBe("2025-12-02T00:00:00.000Z");
    expect(ageToIso("5 hours ago", NOW)).toBe("2025-12-31T19:00:00.000Z");
    expect(ageToIso("10 minutes ago", NOW)).toBe("2025-12-31T23:50:00.000Z");
  });

  it("returns undefined for text it cannot read", () => {
    expect(ageToIso("yesterday", NOW)).toBeUndefined();
    expect(ageToIso("long ago", NOW)).toBeUndefined();
    expect(ageToIso("10 fortnights ago", NOW)).toBeUndefined();
    expect(ageToIso("10", NOW)).toBeUndefined();
    expect(ageToIso("", NOW)).toBeUndefined();
  });

  it("defaults to the current clock", () => {
    expect(ageToIso("1 day ago")).toBe("2025-12-31T00:00:00.000Z");
  });
});

describe("mapBtdigRows", () => {
  const ROW = {
    infoHash: HASH_A,
    name: "Some Movie 2024 1080p",
    sizeBytes: 4_250_000_000,
    uploadedAt: "2026-01-01T00:00:00.000Z",
    magnetUri: `magnet:?xt=urn:btih:${HASH_A}&dn=Some`,
  };

  it("maps rows as seeder-unknown discovery candidates", () => {
    const results = mapBtdigRows([ROW], 10);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      title: "Some Movie 2024 1080p",
      source: "btdig",
      sourceId: HASH_A,
      detailsUrl: `https://btdig.com/${HASH_A}/`,
      magnetUri: ROW.magnetUri,
      sizeBytes: 4_250_000_000,
      uploadedAt: "2026-01-01T00:00:00.000Z",
      seeders: 0,
      leechers: 0,
      seedersUnknown: true,
      trusted: false,
    });
  });

  it("builds a magnet when the row has none", () => {
    const [result] = mapBtdigRows(
      [{ infoHash: HASH_B, name: "Other Show S01" }],
      10,
    );

    expect(result?.magnetUri).toContain(`magnet:?xt=urn:btih:${HASH_B}`);
    expect(result?.sizeBytes).toBeUndefined();
    expect(result?.uploadedAt).toBeUndefined();
  });

  it("respects the limit", () => {
    const rows = [ROW, { ...ROW, infoHash: HASH_B }];
    expect(mapBtdigRows(rows, 1)).toHaveLength(1);
    expect(mapBtdigRows(rows, 2)).toHaveLength(2);
  });
});

import { describe, expect, it } from "vitest";
import {
  languageId,
  mapSubtitlePayload,
  rankSubtitles,
  subtitleQuery,
} from "../src/services/subtitles.js";
import type { SubtitleCandidate } from "../src/services/subtitles.js";

function candidate(over: Partial<SubtitleCandidate> = {}): SubtitleCandidate {
  return {
    fileName: "a.srt",
    releaseName: "",
    language: "eng",
    format: "srt",
    downloads: 10,
    downloadUrl: "https://example/a.gz",
    matchedById: false,
    ...over,
  };
}

describe("subtitleQuery", () => {
  it("strips quality, codec and group noise", () => {
    const query = subtitleQuery("Dune.2021.2160p.HMAX.WEB-DL.DDP5.1.HDR.HEVC-EVO[TGx]");
    expect(query).toContain("Dune");
    expect(query).toContain("2021");
    expect(query).toContain("HMAX");
    // "DDP5.1" must not survive as a stray "1".
    expect(query).not.toMatch(/\bDDP\b/i);
    expect(query).not.toMatch(/\bHEVC\b/i);
    expect(query).not.toMatch(/\[TGx\]/);
    // The release group is noise to a subtitle search.
    expect(query).not.toMatch(/-EVO/);
  });

  it("keeps non-Latin titles intact", () => {
    const query = subtitleQuery("千と千尋の神隠し.2001.1080p.BluRay");
    expect(query).toContain("千と千尋の神隠し");
    expect(query).toContain("2001");
  });

  it("is safe on an empty string", () => {
    expect(subtitleQuery("")).toBe("");
  });
});

describe("languageId", () => {
  it("maps common codes and names to OpenSubtitles ids", () => {
    expect(languageId("en")).toBe("eng");
    expect(languageId("English")).toBe("eng");
    expect(languageId("es")).toBe("spa");
    expect(languageId("Japanese")).toBe("jpn");
    expect(languageId("hi")).toBe("hin");
  });

  it("defaults to English", () => {
    expect(languageId(undefined)).toBe("eng");
    expect(languageId("klingon")).toBe("eng");
  });
});

describe("mapSubtitlePayload", () => {
  it("parses the legacy payload and skips entries with no download link", () => {
    const candidates = mapSubtitlePayload([
      {
        SubFileName: "Dune.srt",
        SubLanguageID: "eng",
        SubDownloadsCnt: "500",
        SubDownloadLink: "https://example/dune.gz",
        MovieReleaseName: "Dune.2021.WEB-DL",
        MatchedBy: "imdbid",
      },
      { SubFileName: "no-link.srt", SubDownloadsCnt: "9999" },
    ]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      fileName: "Dune.srt",
      language: "eng",
      downloads: 500,
      matchedById: true,
    });
  });

  it("returns nothing for a payload that is not a list", () => {
    expect(mapSubtitlePayload({ nope: true })).toEqual([]);
    expect(mapSubtitlePayload(null)).toEqual([]);
  });
});

describe("rankSubtitles", () => {
  it("prefers an exact (id) match over a popular text match", () => {
    const ranked = rankSubtitles([
      candidate({ fileName: "popular.srt", downloads: 999_999 }),
      candidate({ fileName: "exact.srt", downloads: 10, matchedById: true }),
    ]);
    expect(ranked[0]!.fileName).toBe("exact.srt");
  });

  it("falls back to download count", () => {
    const ranked = rankSubtitles([
      candidate({ fileName: "quiet.srt", downloads: 5 }),
      candidate({ fileName: "busy.srt", downloads: 5000 }),
    ]);
    expect(ranked[0]!.fileName).toBe("busy.srt");
  });
});

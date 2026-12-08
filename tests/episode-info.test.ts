import { describe, expect, it } from "vitest";
import { looksLikeSeries, parseEpisode } from "../src/services/episode-info.js";

describe("parseEpisode", () => {
  it("reads a single episode", () => {
    const info = parseEpisode("The.Last.of.Us.S01E05.1080p.WEB.H264");
    expect(info).toMatchObject({ season: 1, episode: 5, pack: false, label: "S01E05" });
  });

  it("reads a season pack written as a bare season", () => {
    const info = parseEpisode("The Last of Us S01 1080p BluRay x265");
    expect(info).toMatchObject({ season: 1, pack: true, label: "S01" });
  });

  it("reads 'Season 2' wording", () => {
    expect(parseEpisode("The Last of Us Season 2 COMPLETE 1080p")).toMatchObject({
      season: 2,
      pack: true,
    });
  });

  it("reads a season range", () => {
    const info = parseEpisode("Breaking Bad S01-S05 1080p BluRay");
    expect(info).toMatchObject({ season: 1, pack: true, label: "S01-S05" });
  });

  it("reads a complete-series release", () => {
    expect(parseEpisode("The Sopranos The Complete Series 1080p")).toMatchObject({
      pack: true,
      label: "Complete",
    });
  });

  it("treats a wide episode range as a season pack", () => {
    const info = parseEpisode("The.Last.of.Us.S01E01-E09.1080p.WEB");
    expect(info.pack).toBe(true);
    expect(info.label).toBe("S01E01-E09");
  });

  it("keeps a two-episode release as an episode entry", () => {
    const info = parseEpisode("Show.S02E03-E04.720p");
    expect(info.pack).toBe(false);
    expect(info.episodeEnd).toBe(4);
  });

  it("reads the 1x05 form", () => {
    expect(parseEpisode("Show 1x05 HDTV")).toMatchObject({ season: 1, episode: 5 });
  });

  it("returns nothing for a plain film title", () => {
    const info = parseEpisode("Dune.Part.Two.2024.2160p.WEB-DL");
    expect(info.pack).toBe(false);
    expect(info.episode).toBeUndefined();
    expect(info.label).toBe("");
  });

  it("does not mistake a film for a series", () => {
    expect(looksLikeSeries("Oppenheimer 2023 1080p BluRay")).toBe(false);
    expect(looksLikeSeries("The Last of Us S01E05 1080p")).toBe(true);
  });
});

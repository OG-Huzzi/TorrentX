import { describe, expect, it } from "vitest";
import {
  isAdultTitle,
  isBlockedTitle,
  isDeceptiveTitle,
} from "../src/services/content-policy.js";
import { yearConsistencyPenalty } from "../src/services/ranking-service.js";

describe("adult content filter", () => {
  it("catches explicit studio and category markers", () => {
    for (const title of [
      "X Art 2013 11 15 Undress Me Amelie 1080p",
      "Some.Release.XXX.2160p",
      "OnlyFans Collection 2024",
      "Brazzers House S01",
    ]) {
      expect(isAdultTitle(title), title).toBe(true);
    }
  });

  it("leaves ordinary films alone", () => {
    for (const title of [
      "Amélie 2001 1080p BluRay",
      "The Matrix (1999) 1080p BrRip",
      "Oppenheimer.2023.1080p.BluRay",
      "The Office US S01E01 1080p",
    ]) {
      expect(isAdultTitle(title), title).toBe(false);
    }
  });

  it("does not block the Adult Swim television brand", () => {
    expect(isAdultTitle("Rick and Morty Adult Swim S01 1080p")).toBe(false);
  });

  it("can be turned off", () => {
    const title = "Some.Release.XXX.2160p";
    expect(isBlockedTitle(title)).toBe(true);
    expect(isBlockedTitle(title, { blockAdult: false })).toBe(false);
  });
});

describe("deceptive release filter", () => {
  it("blocks survey and generator scams", () => {
    expect(isDeceptiveTitle("Free V-Bucks Generator 2026")).toBe(true);
    expect(isDeceptiveTitle("PayPal Generator - working")).toBe(true);
  });

  it("blocks executables disguised as video", () => {
    expect(isDeceptiveTitle("Movie Name 1080p.exe")).toBe(true);
  });

  it("allows a game repack with a setup executable", () => {
    expect(isDeceptiveTitle("Some Game [FitGirl Repack] setup.exe")).toBe(false);
  });
});

describe("year consistency", () => {
  it("penalises a release that states a different year", () => {
    expect(yearConsistencyPenalty("X Art 2013 11 15 Amelie", 2001)).toBeLessThan(0);
  });

  it("does not penalise the right year", () => {
    expect(yearConsistencyPenalty("Amélie 2001 1080p BluRay", 2001)).toBe(0);
  });

  it("does not penalise a pack that includes the right year", () => {
    expect(yearConsistencyPenalty("The Matrix 1-4 Pack 1999-2021", 1999)).toBe(0);
  });

  it("says nothing when the title states no year", () => {
    expect(yearConsistencyPenalty("Amelie BluRay", 2001)).toBe(0);
  });

  it("says nothing when the query resolved no year", () => {
    expect(yearConsistencyPenalty("Anything 2013", undefined)).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import {
  computeRelevance,
  containsPhrase,
  isRelevant,
  normalizeForMatch,
  significantTokens,
} from "../src/services/relevance-service.js";
import { createResult } from "../src/sources/source-utils.js";

function result(title: string) {
  return createResult({ title, source: "test", sourceReliability: 1 });
}

describe("normalizeForMatch", () => {
  it("lowercases, strips accents and punctuation", () => {
    expect(normalizeForMatch("The Matrix! (1999)")).toBe("the matrix 1999");
    expect(normalizeForMatch("Amélie")).toBe("amelie");
    expect(normalizeForMatch("  Spider-Man: No Way Home  ")).toBe("spider man no way home");
    expect(normalizeForMatch("")).toBe("");
  });
});

describe("significantTokens", () => {
  it("drops stopwords and one-character tokens", () => {
    expect(significantTokens("The Matrix")).toEqual(["matrix"]);
    expect(significantTokens("The Lord of the Rings")).toEqual(["lord", "rings"]);
    expect(significantTokens("a b c")).toEqual([]);
  });
});

describe("containsPhrase", () => {
  it("requires whole-word alignment", () => {
    // The real bug this guards: "officer" must not satisfy "the office".
    expect(containsPhrase("the officer s ward", "the office")).toBe(false);
    expect(containsPhrase("the office us s01e01", "the office")).toBe(true);
  });

  it("is false for empty inputs", () => {
    expect(containsPhrase("", "the office")).toBe(false);
    expect(containsPhrase("the office", "")).toBe(false);
  });
});

describe("computeRelevance", () => {
  it("scores a canonical phrase match 1", () => {
    expect(computeRelevance("The.Matrix.1999.1080p.BluRay", "matrix", "The Matrix")).toEqual({
      phrase: true,
      coverage: 1,
      score: 1,
    });
  });

  it("scores a raw query phrase just below the canonical match", () => {
    expect(computeRelevance("The Matrix 1999 1080p", "the matrix")).toEqual({
      phrase: true,
      coverage: 1,
      score: 0.97,
    });
  });

  it("caps token-only matches below any phrase match", () => {
    const tokenOnly = computeRelevance("Matrix Reloaded 1080p", "the matrix", "The Matrix");
    const phrase = computeRelevance("The Matrix 1999 1080p", "the matrix");

    expect(tokenOnly.phrase).toBe(false);
    expect(tokenOnly.coverage).toBe(1);
    expect(tokenOnly.score).toBeCloseTo(0.62, 5);
    expect(tokenOnly.score).toBeLessThan(phrase.score);
  });

  it("scores a title sharing no tokens 0", () => {
    expect(computeRelevance("Windows Activator KMS", "the matrix")).toEqual({
      phrase: false,
      coverage: 0,
      score: 0,
    });
  });

  it("scores an empty title 0", () => {
    expect(computeRelevance("   ", "the matrix")).toEqual({ phrase: false, coverage: 0, score: 0 });
  });
});

describe("isRelevant", () => {
  it("keeps a title that contains the query phrase", () => {
    expect(isRelevant(result("Star.Wars.Return.1080p"), "star wars return")).toBe(true);
    expect(isRelevant(result("The.Office.US.S01E01.720p"), "the office")).toBe(true);
  });

  it("keeps a title that shares every significant token", () => {
    expect(isRelevant(result("Wars Star Return 1080p"), "star wars return")).toBe(true);
  });

  it("drops a title that shares fewer than half the tokens", () => {
    expect(isRelevant(result("Star Trek 2009"), "star wars return")).toBe(false);
    expect(isRelevant(result("The.Matrix.1999.1080p"), "the office")).toBe(false);
  });
});

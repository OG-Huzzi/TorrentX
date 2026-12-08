import type { SearchResult } from "../types/search.js";

/**
 * Words that carry no discriminative power in a title search. Dropping them
 * is what lets "the matrix" match "Matrix.1999.1080p" as readily as
 * "The.Matrix.1999.1080p".
 */
const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "or",
  "to",
  "in",
  "on",
  "for",
  "at",
  "by",
  "with",
  "from",
  "is",
  "it",
  "that",
  "this",
]);

/** Lowercase, strip punctuation, collapse whitespace — the comparison form. */
export function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Significant (non-stopword, length >= 2) tokens of a phrase. */
export function significantTokens(value: string): string[] {
  return normalizeForMatch(value)
    .split(" ")
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

/**
 * Whole-word phrase containment on already-normalised text.
 *
 * Plain `includes` is wrong here: "the officer's ward" contains "the office"
 * as a substring, and that mistake once resolved "the office" to a 2001
 * French film. Padding both sides with a space makes the comparison
 * word-aligned.
 */
export function containsPhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  return ` ${haystack} `.includes(` ${phrase} `);
}

export interface Relevance {
  /** Whole phrase appears in the title (highest confidence). */
  phrase: boolean;
  /** Fraction of significant tokens present, 0..1. */
  coverage: number;
  /** 0..1 relevance used for ranking. */
  score: number;
}

const CANONICAL_PHRASE_SCORE = 1;
const QUERY_PHRASE_SCORE = 0.97;
/** Token-only matches are capped below a whole-phrase match on purpose. */
const TOKEN_MATCH_WEIGHT = 0.62;

/**
 * How well a torrent title matches what the user asked for.
 *
 * Three signals, in decreasing confidence:
 *  1. the canonical title ("The Matrix", resolved from IMDb) appears verbatim
 *  2. the typed query appears verbatim
 *  3. the title contains most of the significant words
 *
 * Without this, a meta-search ranks by swarm health alone and a Windows
 * activator named "KMS Matrix" beats the actual film on seeder count.
 */
export function computeRelevance(
  title: string,
  query: string,
  canonicalName?: string,
): Relevance {
  const haystack = normalizeForMatch(title);
  if (!haystack) return { phrase: false, coverage: 0, score: 0 };

  const canonical = canonicalName ? normalizeForMatch(canonicalName) : "";
  if (canonical && containsPhrase(haystack, canonical)) {
    return { phrase: true, coverage: 1, score: CANONICAL_PHRASE_SCORE };
  }

  const normalizedQuery = normalizeForMatch(query);
  if (normalizedQuery && containsPhrase(haystack, normalizedQuery)) {
    return { phrase: true, coverage: 1, score: QUERY_PHRASE_SCORE };
  }

  // Fall back to the canonical tokens when we know the exact film: the user's
  // query may be a nickname ("matrix") while the releases say "The Matrix".
  const tokens = significantTokens(canonical || query);
  if (tokens.length === 0) return { phrase: false, coverage: 1, score: 0.5 };

  let hits = 0;
  for (const token of tokens) if (containsPhrase(haystack, token)) hits += 1;
  const coverage = hits / tokens.length;
  return { phrase: false, coverage, score: TOKEN_MATCH_WEIGHT * coverage };
}

/**
 * Relevance gate applied before ranking. Results that share almost nothing
 * with the query are dropped outright rather than merely ranked last — a
 * search for a film must not return an unrelated file just because it has
 * more seeders.
 */
export function isRelevant(
  result: SearchResult,
  query: string,
  canonicalName?: string,
): boolean {
  const relevance = computeRelevance(result.title, query, canonicalName);
  if (relevance.phrase) return true;
  // Keep single-token near-misses: a title that carries every significant
  // word of the query is almost always the same work under a different name.
  if (relevance.coverage >= 0.999) return true;
  // Below half the words: not the same work.
  return relevance.coverage >= 0.5;
}

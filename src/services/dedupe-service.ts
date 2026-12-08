import type { SearchResult } from "../types/search.js";
import { infoHashFromMagnet } from "../utils/magnet.js";
import { normalizeTitle } from "../utils/text.js";

export function dedupeResults(results: SearchResult[]): SearchResult[] {
  const bestByMagnet = new Map<string, SearchResult>();
  const bestByFingerprint = new Map<string, SearchResult>();

  for (const result of results) {
    const hash = infoHashFromMagnet(result.magnetUri);
    if (hash) {
      // Same info hash found on multiple sources: keep the healthiest copy
      // (most seeders, then highest score) rather than whichever came first.
      const existing = bestByMagnet.get(hash);
      if (!existing) {
        bestByMagnet.set(hash, result);
      } else if (
        result.seeders > existing.seeders ||
        (result.seeders === existing.seeders && result.score > existing.score)
      ) {
        bestByMagnet.set(hash, result);
      }
      continue;
    }

    const sizeBucket = result.sizeBytes ? Math.round(result.sizeBytes / 10_000_000) : "?";
    const fingerprint = `${normalizeTitle(result.title)}:${sizeBucket}`;
    const existing = bestByFingerprint.get(fingerprint);
    if (!existing || result.seeders > existing.seeders) {
      bestByFingerprint.set(fingerprint, result);
    }
  }

  return [...bestByMagnet.values(), ...bestByFingerprint.values()];
}

/**
 * One row per *film*, not per release.
 *
 * A browse page that shows "Avengers: Endgame 2160p / 1080p / 720p / web" four
 * times is not a browse page — it is one film occupying four slots. Collapsing
 * to the best release per title turns the same data into a list of eight
 * different films, which is what someone scrolling actually wants. The other
 * qualities stay reachable through a search.
 */
export function collapseByFilm(results: SearchResult[]): SearchResult[] {
  const bestByFilm = new Map<string, SearchResult>();

  for (const result of results) {
    const key = filmKey(result.title);
    const existing = bestByFilm.get(key);
    if (!existing) {
      bestByFilm.set(key, result);
      continue;
    }
    if (preferForBrowse(result, existing)) bestByFilm.set(key, result);
  }

  return [...bestByFilm.values()];
}

/**
 * Identity of the work a release belongs to: its title without quality, codec,
 * release-group or season/episode noise. "Avengers: Endgame (2019) 1080p
 * bluray" and "Avengers: Endgame (2019) 2160p web" share a key.
 */
export function filmKey(title: string): string {
  return normalizeTitle(title)
    .replace(/\b(?:bluray|blu-ray|brrip|bdrip|webrip|web|webdl|web-dl|hdtv|dvdrip|remux|repack|proper|extended|uncut|imax|hdr|dv|10bit|8bit)\b/g, " ")
    .replace(/\b(?:s\d{1,2}(?:e\d{1,3})?|season \d+|complete|series)\b/g, " ")
    .replace(/\b\d{3,4}p\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Which of two releases of the same film belongs on a browse page. */
function preferForBrowse(candidate: SearchResult, current: SearchResult): boolean {
  const rank = (result: SearchResult) => QUALITY_RANK[result.quality ?? ""] ?? 0;
  if (rank(candidate) !== rank(current)) return rank(candidate) > rank(current);
  return candidate.seeders > current.seeders;
}

/** Best quality first, so a browse page leads with the sharpest copy. */
const QUALITY_RANK: Record<string, number> = {
  "2160p": 6,
  "1080p": 5,
  "1080i": 3,
  "720p": 3,
  "480p": 2,
  R5: 1,
  SCR: 1,
  TS: 0,
  CAM: 0,
};

/**
 * Interleave results from different sources, round-robin, keeping each
 * source's own ordering.
 *
 * A source's "popular" listing is already ranked by what people took; re-sorting
 * that by seeder count throws the ranking away and lets whichever source
 * happens to report big numbers dominate the page. Concatenating instead makes
 * the first source own every slot. Round-robin keeps each source's opinion
 * while giving every source an equal share of the visible list.
 */
export function interleaveBySource(results: SearchResult[]): SearchResult[] {
  const buckets = new Map<string, SearchResult[]>();
  for (const result of results) {
    const bucket = buckets.get(result.source);
    if (bucket) bucket.push(result);
    else buckets.set(result.source, [result]);
  }

  const queues = [...buckets.values()];
  const merged: SearchResult[] = [];
  let index = 0;
  let added = true;
  while (added) {
    added = false;
    for (const queue of queues) {
      const next = queue[index];
      if (next) {
        merged.push(next);
        added = true;
      }
    }
    index += 1;
  }
  return merged;
}

import type { SearchResult } from "../types/search.js";
import { parseEpisode } from "./episode-info.js";

/**
 * One row a person can pick when the thing they want is a TV show.
 *
 * A film has one meaningful question — "how good a copy?" — so it gets the
 * three quality tiers. A show has a different one: "which season?". A nine
 * season series cannot be browsed three tiers at a time, so the picker lists
 * every season reachable in the results, plus the complete-series pack when
 * one exists.
 */
export interface SeasonChoice {
  /** "Season 3", "All seasons", "Episode S03E05". */
  label: string;
  /** Sorting key: -1 for the complete pack, 0 for unnumbered, else the season. */
  order: number;
  /** The best release for this row. */
  result: SearchResult;
  /** How many releases back this row up. */
  releaseCount: number;
  /** True when the row is a single episode rather than a season. */
  episode: boolean;
  /**
   * A "season pack" that is far too small to hold a season — almost always one
   * episode whose uploader left the episode number out. Still offered, because
   * it may be the only copy, but labelled so nobody is surprised.
   */
  suspect: boolean;
}

/** Below this a "season pack" is almost certainly one episode mislabelled. */
const PLAUSIBLE_PACK_BYTES = 1_500_000_000;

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
 * Build the season list for a series.
 *
 * Every season that appears in the results gets exactly one row, holding the
 * release a person should actually download: a whole-season pack if one
 * exists, the sharpest quality among those, and never a single episode when a
 * pack is available. Episodes are offered only for seasons that have no pack
 * at all, so a show never becomes a wall of episode rows.
 */
export function pickSeasonChoices(results: readonly SearchResult[]): SeasonChoice[] {
  const usable = results.filter(
    (result) =>
      Boolean(result.magnetUri ?? result.torrentUrl) &&
      (QUALITY_RANK[result.quality ?? ""] ?? 2) >= 1,
  );

  const bySeason = new Map<number, SearchResult[]>();
  const complete: SearchResult[] = [];
  const unnumbered: SearchResult[] = [];
  const episodesOnly = new Map<number, SearchResult[]>();

  for (const result of usable) {
    const info = parseEpisode(result.title);
    if (info.label === "Complete") {
      complete.push(result);
      continue;
    }
    if (info.season === undefined) {
      unnumbered.push(result);
      continue;
    }
    if (info.pack) {
      const bucket = bySeason.get(info.season);
      if (bucket) bucket.push(result);
      else bySeason.set(info.season, [result]);
    } else {
      const bucket = episodesOnly.get(info.season);
      if (bucket) bucket.push(result);
      else episodesOnly.set(info.season, [result]);
    }
  }

  const choices: SeasonChoice[] = [];

  const completeBest = complete.sort(bestFirst)[0];
  if (completeBest) {
    choices.push({
      label: "All seasons",
      order: -1,
      result: completeBest,
      releaseCount: complete.length,
      episode: false,
      suspect: false,
    });
  }

  // Seasons that have a pack, plus seasons that only have episodes.
  const seasons = [...new Set([...bySeason.keys(), ...episodesOnly.keys()])].sort(
    (a, b) => a - b,
  );

  for (const season of seasons) {
    const packs = bySeason.get(season) ?? [];
    const episodes = episodesOnly.get(season) ?? [];
    if (packs.length > 0) {
      const best = packs.sort(bestFirst)[0]!;
      choices.push({
        label: `Season ${season}`,
        order: season,
        result: best,
        releaseCount: packs.length,
        episode: false,
        suspect: isSuspectPack(best),
      });
      continue;
    }
    // No pack for this season: offer its most-watched episode and let the ALL
    // list carry the rest.
    const best = episodes.sort(bestFirst)[0];
    if (!best) continue;
    const info = parseEpisode(best.title);
    choices.push({
      label: `Episode ${info.label || `S${String(season).padStart(2, "0")}`}`,
      order: season,
      result: best,
      releaseCount: episodes.length,
      episode: true,
      suspect: false,
    });
  }

  // Releases with no season marker at all (a bare show pack) go last.
  const unnumberedBest = unnumbered.sort(bestFirst)[0];
  if (unnumberedBest && choices.length === 0) {
    choices.push({
      label: "All releases",
      order: 0,
      result: unnumberedBest,
      releaseCount: unnumbered.length,
      episode: false,
      suspect: false,
    });
  }

  return choices;
}

/** A "season pack" smaller than one episode cannot be a season. */
export function isSuspectPack(result: SearchResult): boolean {
  if (!parseEpisode(result.title).pack) return false;
  return (result.sizeBytes ?? 0) < PLAUSIBLE_PACK_BYTES;
}

/**
 * Which of two releases of the same season to actually download.
 *
 * A season pack beats a lone episode, because "Season 3" should mean the
 * season. Among packs the sharpest wins, then the biggest — a 358 MB "S01" of
 * a six-episode show is one episode wearing a season's name, and the real
 * pack is an order of magnitude larger. Seeders only break exact ties.
 */
export function bestFirst(a: SearchResult, b: SearchResult): number {
  const packRank = (result: SearchResult) => {
    const info = parseEpisode(result.title);
    if (!info.pack) return 0;
    return (result.sizeBytes ?? 0) >= PLAUSIBLE_PACK_BYTES ? 2 : 1;
  };
  const byPack = packRank(b) - packRank(a);
  if (byPack !== 0) return byPack;

  const byQuality = (QUALITY_RANK[b.quality ?? ""] ?? 0) - (QUALITY_RANK[a.quality ?? ""] ?? 0);
  if (byQuality !== 0) return byQuality;

  const bySize = (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0);
  if (bySize !== 0) return bySize;

  return b.seeders - a.seeders;
}

import type { SearchResult } from "../types/search.js";
import { formatSize } from "../utils/size.js";
import { sourceTag } from "../ui/tui-theme.js";
import { parseEpisode } from "./episode-info.js";

/**
 * Ordering of release qualities, best first. Cinema recordings rank below
 * every real release: they are watchable but nobody should be offered a CAM
 * rip as "the best copy" when a WEB-DL exists.
 */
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

/** A tier is only offered when the swarm is big enough to actually finish. */
const HEALTHY_SEEDS = 5;
const SMALL_FILE_SEEDS = 3;
/** Above this, a "small" copy is not small. */
const SMALL_FILE_MAX_BYTES = 4 * 1024 * 1024 * 1024;
/**
 * A whole season is legitimately larger than a single film, so the "smallest"
 * tier gets a wider ceiling in series mode — otherwise it is always empty.
 */
const SMALL_SEASON_MAX_BYTES = 20 * 1024 * 1024 * 1024;
/**
 * Below this a "release" is not a film: it is a sample, a subtitle pack, a
 * screenshot bundle or straight-up junk. A 972 KB "copy of Dune" must never be
 * offered as the small option.
 */
const MIN_USABLE_BYTES = 50 * 1024 * 1024;
/**
 * "BEST" recommends the sharpest copy a person will actually download. A 29 GB
 * remux is technically sharper, but handing it to someone who asked for the
 * best film to watch tonight is not helpful — it is still one keystroke away
 * under "all releases".
 */
const BEST_MAX_BYTES = 15 * 1024 * 1024 * 1024;

export interface ReleaseTier {
  id: "best" | "good" | "small";
  /** Big friendly label: "BEST", "GOOD", "SMALL". */
  label: string;
  /** One line explaining the trade-off, e.g. "sharpest picture". */
  hint: string;
  /** What the release covers: "S01", "S01E05", "Complete". Series only. */
  scope?: string;
  result: SearchResult;
}

export interface TierOptions {
  /**
   * The resolved work is a series, so a single episode is not "a copy of the
   * show". Packs are preferred and every tier is labelled with its scope.
   */
  series?: boolean;
}

const MULTI_WORK_PACK =
  /\b\d+\s*(?:videos?|movies?|films?)\b|\b(?:movies?|films?|holiday|christmas)\s+(?:collection|anthology|specials|pack|bundle)\b|\b(?:complete|favourite|favorite)\s+(?:[\w'-]+\s+){0,2}(?:movies?|films?)\s+(?:collection|pack)\b/i;

/** True when a release title looks like a multi-film compilation pack rather than one title. */
export function isMultiWorkPack(title: string): boolean {
  return MULTI_WORK_PACK.test(title);
}

/**
 * Collapse a list of releases into the three choices a person actually wants
 * to make: the sharpest copy, a sensible everyday copy, and the one that
 * downloads fastest. Everything else stays behind "all releases".
 *
 * Tiers never repeat a result, and a tier is skipped rather than filled with
 * a dead, truncated or low-quality torrent.
 */
export function pickReleaseTiers(
  results: readonly SearchResult[],
  options: TierOptions = {},
): ReleaseTier[] {
  const usable = results.filter(
    (result) =>
      // A row without a magnet or .torrent URL cannot be downloaded at all,
      // and a row without a size cannot be judged as a whole film.
      Boolean(result.magnetUri ?? result.torrentUrl) &&
      result.sizeBytes !== undefined &&
      result.sizeBytes >= MIN_USABLE_BYTES &&
      (QUALITY_RANK[result.quality ?? ""] ?? 2) >= 1,
  );
  if (usable.length === 0) return [];

  // For a series, a single episode is not a copy of the show. Offer whole
  // seasons when they exist and fall back to episodes only when nothing else
  // is available — and say which one the tier is either way.
  let pool = usable;
  if (options.series) {
    const packs = usable.filter((result) => parseEpisode(result.title).pack);
    pool = packs.length > 0 ? packs : usable;
  } else {
    // For a film, skip multi-movie compilation packs (e.g. "100 videos")
    // when single-film releases are available.
    const singleTitles = usable.filter((result) => !isMultiWorkPack(result.title));
    if (singleTitles.length > 0) pool = singleTitles;
  }

  const chosen = new Set<string>();
  const tiers: ReleaseTier[] = [];

  const take = (
    id: ReleaseTier["id"],
    label: string,
    hint: string,
    candidate?: SearchResult,
  ) => {
    if (!candidate || chosen.has(candidate.id)) return;
    chosen.add(candidate.id);
    const scope = options.series ? scopeOf(candidate, pool) : undefined;
    tiers.push({
      id,
      label,
      hint,
      ...(scope ? { scope } : {}),
      result: candidate,
    });
  };

  const healthy = pool.filter((result) => result.seeders >= HEALTHY_SEEDS);
  const candidates = healthy.length > 0 ? healthy : pool;
  const byQuality = (a: SearchResult, b: SearchResult) =>
    (QUALITY_RANK[b.quality ?? ""] ?? 2) - (QUALITY_RANK[a.quality ?? ""] ?? 2) || b.seeders - a.seeders;

  // BEST: the sharpest copy that is alive *and* reasonably sized.
  const sensible = candidates.filter(
    (result) => (result.sizeBytes ?? Infinity) <= BEST_MAX_BYTES,
  );
  const best = [...(sensible.length > 0 ? sensible : candidates)].sort(byQuality)[0];
  take("best", "BEST", "sharpest", best);

  // GOOD: the most-seeded everyday copy (1080p when available).
  const good = [...candidates]
    .filter((result) => !chosen.has(result.id))
    .sort((a, b) => qualityBucket(b) - qualityBucket(a) || b.seeders - a.seeders)[0];
  take("good", "GOOD", "most seeds", good);

  // SMALL: the smallest whole copy that still has a live swarm. A copy whose
  // quality is known is preferred over an unnamed file of similar size — an
  // unlabelled 245 MB "Dune" is far more likely to be a trailer than a rip.
  const small = [...pool]
    .filter(
      (result) =>
        !chosen.has(result.id) &&
        result.seeders >= SMALL_FILE_SEEDS &&
        (result.sizeBytes ?? Infinity) <=
          (options.series ? SMALL_SEASON_MAX_BYTES : SMALL_FILE_MAX_BYTES),
    )
    .sort(
      (a, b) =>
        Number(Boolean(b.quality)) - Number(Boolean(a.quality)) ||
        (a.sizeBytes ?? Infinity) - (b.sizeBytes ?? Infinity),
    )[0];
  take("small", "SMALL", "smallest", small);

  return tiers;
}

/**
 * The scope label for a series release. A season pack is described by its
 * season ("S01"); a lone episode by its number ("S01E05").
 */
function scopeOf(result: SearchResult, pool: readonly SearchResult[]): string | undefined {
  const info = parseEpisode(result.title);
  if (info.label) return info.label;
  // A series result with no season marker at all is most likely a full pack.
  return pool.length > 0 && !pool.some((entry) => parseEpisode(entry.title).episode !== undefined)
    ? "Complete"
    : undefined;
}

/** One-line summary of a release for the picker rows. */
export function describeRelease(result: SearchResult): string {
  const parts: string[] = [];
  parts.push(prettyQuality(result.quality));
  parts.push(formatSize(result.sizeBytes));
  parts.push(`${result.seeders} seeds`);
  parts.push(sourceTag(result.source));
  return parts.join("  ·  ");
}

export function prettyQuality(quality: string | undefined): string {
  if (!quality) return "—";
  if (quality === "2160p") return "4K";
  if (quality === "CAM") return "CAM (cinema)";
  return quality;
}

/**
 * 1080p is the sweet spot for "a normal copy": high enough to look good,
 * small enough to not fill the disk.
 */
function qualityBucket(result: SearchResult): number {
  if (result.quality === "1080p") return 3;
  if (result.quality === "2160p") return 2;
  if (result.quality === "720p") return 1;
  return 0;
}

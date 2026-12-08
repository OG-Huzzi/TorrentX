import type { HttpClient } from "../services/http-client.js";
import { stripControlChars } from "../utils/text.js";
import { CINEMETA_HOSTS } from "./mirrors.js";
import { raceMirrors } from "./source-utils.js";

/** A canonical film or show resolved from a free-text query. */
export interface CatalogTitle {
  /** IMDb id, e.g. "tt1160419". */
  imdbId: string;
  type: "movie" | "series";
  name: string;
  year?: number;
  posterUrl?: string;
  backgroundUrl?: string;
  rating?: number;
  genres?: string[];
  overview?: string;
  runtimeMinutes?: number;
  /** Release label from the catalog, e.g. "2021" or "2008-2013". */
  releaseInfo?: string;
  /** Stremio popularity score — used to break exact-title ties. */
  popularity?: number;
}

interface CinemetaMeta {
  id?: string;
  imdb_id?: string;
  type?: string;
  name?: string;
  releaseInfo?: string;
  year?: string;
  poster?: string;
  background?: string;
  imdbRating?: string;
  genre?: string[];
  genres?: string[];
  description?: string;
  runtime?: string;
  popularity?: number;
}

interface CinemetaCatalogResponse {
  metas?: CinemetaMeta[];
}

interface CinemetaMetaResponse {
  meta?: CinemetaMeta;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Process-wide cache. The search engine resolves the canonical title for a
 * query and the Torrentio adapter then resolves IMDb ids for the same query;
 * sharing the map means the catalogue is hit once, not twice.
 */
const sharedSearchCache = new Map<string, { titles: CatalogTitle[]; expiresAt: number }>();

/** Test hook: forget every cached catalogue answer. */
export function resetCinemetaCache(): void {
  sharedSearchCache.clear();
}

/**
 * Cinemeta is Stremio's open metadata catalogue: a free, key-less, very fast
 * (50-400 ms) IMDb-backed index of films and shows. TorrentX uses it to turn
 * a free-text search into canonical titles — which is what makes it possible
 * to say "this is the 2021 Dune, here are its 500 releases" instead of
 * dumping a thousand loosely matching torrent names at the user.
 */
export class CinemetaClient {
  private get cache(): Map<string, { titles: CatalogTitle[]; expiresAt: number }> {
    return sharedSearchCache;
  }

  constructor(private readonly http: HttpClient) {}

  /**
   * Search films and/or shows by title. Results are de-duplicated by IMDb id
   * and ordered exactly as the catalogue returns them (best match first).
   */
  async searchTitles(
    query: string,
    options: {
      types?: ReadonlyArray<"movie" | "series">;
      limit?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<CatalogTitle[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const types = options.types ?? (["movie", "series"] as const);
    const limit = Math.max(1, options.limit ?? 12);
    const cacheKey = `${trimmed.toLowerCase()}|${types.join(",")}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.titles.slice(0, limit);

    // One failing type must not lose the other's results, but *every* type
    // failing means the catalogue is unreachable — that is an error, not an
    // empty result, and the caller needs to know the difference.
    const outcomes = await Promise.all(
      types.map((type) =>
        this.searchOneType(trimmed, type, options.signal).then(
          (value) => ({ ok: true as const, value }),
          (error: unknown) => ({ ok: false as const, error }),
        ),
      ),
    );
    const settled = outcomes.map((outcome) => (outcome.ok ? outcome.value : []));

    if (outcomes.length > 0 && outcomes.every((outcome) => !outcome.ok)) {
      const first = outcomes[0]!;
      throw first.ok ? new Error("catalogue unavailable") : first.error;
    }

    const seen = new Set<string>();
    const titles: CatalogTitle[] = [];
    // Interleave the per-type lists instead of concatenating them: with a
    // plain concat every movie slot filled the limit and the matching series
    // never made the cut ("game of thrones" resolved to a documentary).
    const maxLength = Math.max(0, ...settled.map((list) => list.length));
    for (let index = 0; index < maxLength; index += 1) {
      for (const list of settled) {
        const title = list[index];
        if (!title || seen.has(title.imdbId)) continue;
        seen.add(title.imdbId);
        titles.push(title);
      }
    }

    this.cache.set(cacheKey, { titles, expiresAt: Date.now() + CACHE_TTL_MS });
    return titles.slice(0, limit);
  }

  /** Fetch the full record for one title (rating, genres, overview, runtime). */
  async getTitle(
    imdbId: string,
    type: "movie" | "series",
    signal?: AbortSignal,
  ): Promise<CatalogTitle | undefined> {
    if (!/^tt\d+$/.test(imdbId)) return undefined;
    try {
      const payload = await raceMirrors(
        CINEMETA_HOSTS,
        (host, mirrorSignal) =>
          this.http.json<CinemetaMetaResponse>(
            `https://${host}/meta/${type}/${imdbId}.json`,
            mirrorSignal,
          ),
        signal,
        { isEmpty: (payload) => !payload.meta },
      );
      return payload.meta ? mapMeta(payload.meta, type) : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Enrich catalogue entries with rating/genres/overview in parallel. Used by
   * the picker screen so each card can show a star rating without a second
   * round-trip when the user selects it.
   */
  async hydrate(
    titles: CatalogTitle[],
    options: { limit?: number; signal?: AbortSignal } = {},
  ): Promise<CatalogTitle[]> {
    const limit = Math.max(0, options.limit ?? 8);
    const detailed = await Promise.all(
      titles.slice(0, limit).map(async (title) => {
        const full = await this.getTitle(title.imdbId, title.type, options.signal);
        return full ? { ...title, ...full, name: full.name || title.name } : title;
      }),
    );
    return [...detailed, ...titles.slice(limit)];
  }

  private async searchOneType(
    query: string,
    type: "movie" | "series",
    signal?: AbortSignal,
  ): Promise<CatalogTitle[]> {
    const payload = await raceMirrors(
      CINEMETA_HOSTS,
      (host, mirrorSignal) => {
        // The catalogue route embeds the query in the path segment after
        // "search="; encoding keeps spaces, apostrophes and "+" safe.
        const path = `catalog/${type}/top/search=${encodeURIComponent(query)}.json`;
        return this.http.json<CinemetaCatalogResponse>(`https://${host}/${path}`, mirrorSignal);
      },
      signal,
      { isEmpty: (payload) => (payload.metas?.length ?? 0) === 0 },
    );

    return (payload.metas ?? [])
      .map((meta) => mapMeta(meta, type))
      .filter((title): title is CatalogTitle => title !== undefined);
  }
}

export function mapMeta(meta: CinemetaMeta, fallbackType: "movie" | "series"): CatalogTitle | undefined {
  const imdbId = meta.imdb_id ?? meta.id;
  if (!imdbId || !/^tt\d+$/.test(imdbId)) return undefined;
  const name = stripControlChars(meta.name ?? "").trim();
  if (!name) return undefined;

  const type = meta.type === "series" ? "series" : meta.type === "movie" ? "movie" : fallbackType;
  const releaseInfo = meta.releaseInfo ? stripControlChars(meta.releaseInfo).trim() : undefined;
  const year = parseYear(meta.year ?? releaseInfo);
  const rating = Number.parseFloat(meta.imdbRating ?? "");
  const genres = meta.genre ?? meta.genres;
  const runtimeMinutes = parseRuntime(meta.runtime);

  return {
    imdbId,
    type,
    name,
    ...(year !== undefined ? { year } : {}),
    ...(meta.poster ? { posterUrl: meta.poster } : {}),
    ...(meta.background ? { backgroundUrl: meta.background } : {}),
    ...(Number.isFinite(rating) && rating > 0 ? { rating } : {}),
    ...(genres?.length ? { genres: genres.map((genre) => stripControlChars(genre)) } : {}),
    ...(meta.description
      ? { overview: stripControlChars(meta.description).trim() }
      : {}),
    ...(runtimeMinutes !== undefined ? { runtimeMinutes } : {}),
    ...(releaseInfo ? { releaseInfo } : {}),
    ...(typeof meta.popularity === "number" && Number.isFinite(meta.popularity)
      ? { popularity: meta.popularity }
      : {}),
  };
}

function parseYear(value: string | undefined): number | undefined {
  const match = value?.match(/\b(18|19|20)\d{2}\b/);
  return match ? Number.parseInt(match[0], 10) : undefined;
}

function parseRuntime(value: string | undefined): number | undefined {
  const match = value?.match(/(\d+)\s*min/i);
  return match ? Number.parseInt(match[1]!, 10) : undefined;
}

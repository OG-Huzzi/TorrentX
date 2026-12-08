import type { TorrentXConfig } from "../types/config.js";
import type { MediaType } from "../types/search.js";
import { HttpClient } from "../services/http-client.js";
import { CinemetaClient, type CatalogTitle } from "../sources/cinemeta.js";
import { normalizeForMatch, containsPhrase } from "../services/relevance-service.js";

/**
 * The slice of the catalogue the search engine depends on. Keeping it an
 * interface lets tests run the engine without any network access.
 */
export interface TitleCatalog {
  search(
    query: string,
    options?: {
      mediaType?: MediaType | undefined;
      limit?: number;
      hydrate?: boolean;
      signal?: AbortSignal;
    },
  ): Promise<CatalogTitle[]>;
  best(query: string, mediaType?: MediaType, signal?: AbortSignal): Promise<CatalogTitle | undefined>;
}

/**
 * Resolves free-text film/TV searches to canonical works.
 *
 * "dune" is three different films and a TV series; "the matrix" is also the
 * name of a Windows activator. Mapping the query to an IMDb-backed title
 * first is what lets TorrentX say "you mean Dune (2021)" and then show that
 * film's releases instead of everything containing the word "dune".
 */
export class CatalogService implements TitleCatalog {
  private readonly cinemeta: CinemetaClient;
  /** Cached best-match per normalised query so repeat searches are instant. */
  private readonly bestCache = new Map<string, { title: CatalogTitle | undefined; expiresAt: number }>();
  /**
   * When the catalogue times out or is blocked, stop asking for a while.
   *
   * The engine waits for this lookup before fanning out, so a catalogue that
   * has started timing out would otherwise add its full timeout to *every*
   * search. One slow lookup must not make the whole app feel broken.
   */
  private unavailableUntil = 0;

  constructor(
    config: TorrentXConfig,
    http: HttpClient = new HttpClient(config),
  ) {
    this.cinemeta = new CinemetaClient(http);
  }

  /** Candidate works for a query, best match first, with ratings filled in. */
  async search(
    query: string,
    options: {
      mediaType?: MediaType | undefined;
      limit?: number;
      hydrate?: boolean;
      signal?: AbortSignal;
    } = {},
  ): Promise<CatalogTitle[]> {
    const types = catalogTypesFor(options.mediaType);
    if (types.length === 0) return [];
    const titles = await this.cinemeta.searchTitles(query, {
      types,
      limit: options.limit ?? 12,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (options.hydrate === false) return rankForPicker(titles, query);
    const hydrated = await this.cinemeta.hydrate(titles, {
      limit: options.limit ?? 8,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    return rankForPicker(hydrated, query);
  }

  /**
   * The single best-matching work for a query, or undefined when the query is
   * not a film/show (a game, a piece of software, a person's name…).
   *
   * A candidate is only accepted when it shares enough of the query text —
   * the catalogue is happy to return "Dune" for "dun", which would be wrong.
   */
  async best(
    query: string,
    mediaType?: MediaType,
    signal?: AbortSignal,
  ): Promise<CatalogTitle | undefined> {
    const normalized = normalizeForMatch(query);
    if (!normalized) return undefined;

    const cacheKey = `${normalized}|${mediaType ?? ""}`;
    const cached = this.bestCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.title;
    // Known-unreachable: answer immediately instead of making the user wait.
    if (Date.now() < this.unavailableUntil) return undefined;

    const types = catalogTypesFor(mediaType);
    if (types.length === 0) return undefined;

    let titles: CatalogTitle[];
    try {
      titles = await this.cinemeta.searchTitles(query, {
        types,
        limit: 12,
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      // Only a real failure (timeout, block, network) trips the breaker; a
      // cancelled search must not disable the catalogue for the next one.
      if (!isAbortError(error)) this.unavailableUntil = Date.now() + CATALOG_BACKOFF_MS;
      return undefined;
    }

    const preferredType = types.length === 1 ? types[0] : undefined;
    const scored = titles
      .map((candidate) => ({
        candidate,
        score: candidateScore(candidate, normalized, preferredType),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    const best = scored.length === 0 ? undefined : await this.pickBest(scored, signal);

    this.bestCache.set(cacheKey, { title: best, expiresAt: Date.now() + 60 * 60 * 1000 });
    return best;
  }

  /**
   * Several works can share a title exactly — "The Office" is a 1996 film and
   * a 2005 show; "Dune" is 1984 and 2021. The catalogue's search order is not
   * a popularity ranking, so the tied candidates are looked up and the most
   * popular one wins. Only ties pay for this, so the common case stays fast.
   */
  private async pickBest(
    scored: ReadonlyArray<{ candidate: CatalogTitle; score: number }>,
    signal?: AbortSignal,
  ): Promise<CatalogTitle> {
    const top = scored[0]!;
    const tied = scored.filter((entry) => entry.score === top.score).slice(0, 3);
    if (tied.length === 1) return top.candidate;

    const hydrated = await Promise.all(
      tied.map(async (entry) => {
        const full = await this.cinemeta.getTitle(
          entry.candidate.imdbId,
          entry.candidate.type,
          signal,
        );
        return { ...entry, popularity: full?.popularity ?? 0 };
      }),
    );
    // Stable: on an exact popularity tie the catalogue order is kept.
    return hydrated.sort((a, b) => b.popularity - a.popularity)[0]!.candidate;
  }
}

/**
 * How well a catalogue entry answers the query. Exact title beats a title that
 * merely starts with the query, which beats one that contains it, which beats
 * a loose token match. The catalogue's own ordering (popularity) breaks ties,
 * so `sort` stays stable and the newest/most popular film wins among equals.
 */
export function candidateScore(
  title: CatalogTitle,
  normalizedQuery: string,
  preferredType?: "movie" | "series",
): number {
  const candidate = normalizeForMatch(title.name);
  if (!candidate) return 0;

  let score = 0;
  if (candidate === normalizedQuery) score = 100;
  else if (candidate.startsWith(`${normalizedQuery} `)) score = 70;
  else if (containsPhrase(candidate, normalizedQuery)) score = 50;
  else if (hasAllTokens(candidate, normalizedQuery)) score = 30;
  else return 0;

  // The user asked for a specific kind: honour it when both exist.
  if (preferredType && title.type === preferredType) score += 15;
  return score;
}

/**
 * How long to stop asking the catalogue after it fails. Long enough to skip a
 * bad patch, short enough that a recovered connection is noticed quickly.
 */
const CATALOG_BACKOFF_MS = 60_000;

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * Order catalogue hits the way a person would: exact title matches first, then
 * titles that start with the query, and inside each band the most popular work
 * wins. Without this the picker listed "The Last of Us (2016)" — a minor film —
 * above the 2023 series everybody means, purely because movies are fetched
 * before series.
 */
export function rankForPicker(
  titles: readonly CatalogTitle[],
  query: string,
): CatalogTitle[] {
  const normalized = normalizeForMatch(query);
  const band = (title: CatalogTitle) => {
    const candidate = normalizeForMatch(title.name);
    if (candidate === normalized) return 3;
    if (candidate.startsWith(`${normalized} `)) return 2;
    if (containsPhrase(candidate, normalized)) return 1;
    return 0;
  };
  // Stable sort: the catalogue's own order breaks remaining ties.
  return [...titles].sort(
    (a, b) => band(b) - band(a) || (b.popularity ?? 0) - (a.popularity ?? 0),
  );
}

/**
 * Whether a catalogue hit is really what the user typed. Requires either the
 * full query phrase inside the title ("dune part two" → "Dune: Part Two") or
 * every significant query word present ("matrix" → "The Matrix").
 */
export function isConfidentMatch(title: CatalogTitle, normalizedQuery: string): boolean {
  return candidateScore(title, normalizedQuery) > 0;
}

function hasAllTokens(candidate: string, normalizedQuery: string): boolean {
  const tokens = normalizedQuery.split(" ").filter((token) => token.length >= 2);
  return tokens.length > 0 && tokens.every((token) => containsPhrase(candidate, token));
}

export function catalogTypesFor(
  mediaType: MediaType | undefined,
): ReadonlyArray<"movie" | "series"> {
  switch (mediaType) {
    case "movie":
    case "documentary":
      return ["movie"];
    case "tv":
    case "anime":
      return ["series"];
    case undefined:
    case "other":
      return ["movie", "series"];
    default:
      return [];
  }
}

export type MediaType =
  | "movie"
  | "tv"
  | "anime"
  | "game"
  | "software"
  | "documentary"
  | "other";

export type Region =
  | "global"
  | "usa"
  | "india"
  | "japan"
  | "korea"
  | "china"
  | "europe";

export interface SearchIntent {
  query: string;
  /**
   * The query exactly as typed, before media/region words were stripped.
   * Catalogue lookups use this: "Squid Game" is a title, not a command.
   */
  rawQuery?: string;
  mediaType?: MediaType;
  region?: Region;
  language?: string;
  preferredSources: string[];
  terms: string[];
  /** Canonical work the query resolves to (from the IMDb catalogue). */
  canonicalTitle?: string;
  canonicalYear?: number;
  canonicalType?: "movie" | "series";
  /** IMDb id of the canonical work, e.g. "tt1160419". */
  canonicalImdbId?: string;
}

export interface SearchFilters {
  quality?: string;
  source?: string[];
  minSizeBytes?: number;
  maxSizeBytes?: number;
  language?: string;
  minSeeders?: number;
  codec?: string;
  mediaType?: MediaType;
}

export interface SearchRequest {
  query: string;
  intent: SearchIntent;
  filters: SearchFilters;
  limit: number;
  signal?: AbortSignal;
  /** When set, sources serve their top/popular listings instead of a search. */
  top?: TopPeriod;
}

/**
 * Browse mode for a source's own listing.
 *
 * - `today`: what came out in the last 24 hours
 * - `week`: the best of the last 7 days
 * - `popular`: the all-time best, ranked by how many people actually took it
 */
export type TopPeriod = "today" | "week" | "popular";

export interface MediaMetadata {
  title: string;
  year?: number;
  rating?: number;
  posterUrl?: string;
  language?: string;
  country?: string;
  genres?: string[];
  runtimeMinutes?: number;
  overview?: string;
}

export interface SearchResult {
  id: string;
  title: string;
  source: string;
  sourceId?: string;
  detailsUrl?: string;
  magnetUri?: string;
  torrentUrl?: string;
  sizeBytes?: number;
  seeders: number;
  leechers: number;
  uploadedAt?: string;
  quality?: string;
  codec?: string;
  language?: string;
  mediaType?: MediaType;
  region?: Region;
  trusted: boolean;
  sourceReliability: number;
  score: number;
  /**
   * The source cannot report swarm health (e.g. a DHT index like BTDigg).
   * Such rows are still worth showing — they may be the only copy of an
   * obscure film — but they must not be treated as dead for having 0 seeders.
   */
  seedersUnknown?: boolean;
  metadata?: MediaMetadata;
}

export interface SourceAdapter {
  readonly id: string;
  readonly name: string;
  readonly reliability: number;
  readonly mediaTypes: readonly MediaType[];
  readonly regions: readonly Region[];
  /** Set on adapters that serve top/popular listings (request.top). */
  readonly supportsTop?: boolean;
  search(request: SearchRequest): Promise<SearchResult[]>;
}

export type SourceFailureKind =
  | "blocked"
  | "cancelled"
  | "invalid_response"
  | "network"
  | "payment_required"
  | "rate_limited"
  | "timeout"
  | "unavailable";

export interface SourceRun {
  source: string;
  durationMs: number;
  resultCount: number;
  cached: boolean;
  error?: string;
  failureKind?: SourceFailureKind;
}

export interface SearchReport {
  query: string;
  intent: SearchIntent;
  results: SearchResult[];
  sources: SourceRun[];
  durationMs: number;
  cached: boolean;
  /** How many metadata enrichments failed during this search (0 = none). */
  metadataFailures?: number;
}

export interface SearchProgress extends SearchReport {
  completedSources: number;
  totalSources: number;
}

export type SearchProgressListener = (progress: SearchProgress) => void;

export interface SearchOptions extends SearchFilters {
  limit?: number;
  cache?: boolean;
  enrich?: boolean;
  expandQuery?: boolean;
  sourceTimeoutMs?: number;
  signal?: AbortSignal;
  /** Browse the top listings ("today" | "week") instead of searching. */
  top?: TopPeriod;
  /**
   * A work the caller has already chosen. The engine then skips its own
   * catalogue lookup and searches for exactly this title — which is how the
   * guided picker turns "I want the 2021 Dune" into an unambiguous search.
   */
  canonical?: CanonicalChoice;
}

export interface CanonicalChoice {
  imdbId: string;
  type: "movie" | "series";
  name: string;
  year?: number;
}

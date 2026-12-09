import type { TorrentXConfig } from "../types/config.js";
import type {
  MediaType,
  SearchIntent,
  SearchOptions,
  SearchProgressListener,
  SearchReport,
  SearchRequest,
  SearchResult,
  SourceAdapter,
  SourceRun,
} from "../types/search.js";
import { CacheService } from "../services/cache-service.js";
import { collapseByFilm, dedupeResults, interleaveBySource } from "../services/dedupe-service.js";
import { looksLikeSeries } from "../services/episode-info.js";
import { applyFilters } from "../services/filter-service.js";
import { MetadataService } from "../services/metadata-service.js";
import { rankResults } from "../services/ranking-service.js";
import { isRelevant } from "../services/relevance-service.js";
import { isBlockedTitle } from "../services/content-policy.js";
import { describeSourceFailure } from "../services/source-failure.js";
import { SourceHealthTracker } from "../services/source-health.js";
import { VpnKillSwitchError } from "../services/vpn-kill-switch.js";
import { infoHashFromMagnet } from "../utils/magnet.js";
import { CatalogService, type TitleCatalog } from "./catalog-service.js";
import { inferSearchIntent, expandQuery } from "./query-intelligence.js";
import type { CatalogTitle } from "../sources/cinemeta.js";

interface CachedSearch {
  results: SearchResult[];
  sources: SourceRun[];
}

/**
 * Upper bound on the catalogue lookup that runs before every search. The
 * catalogue normally answers in 50-400 ms; a blocked host must not stall the
 * whole search, so the lookup is abandoned at this point and the query is
 * treated as "not a catalogue title". The catalogue itself backs off for a
 * minute after a failure, so a dead host costs this once, not every search.
 */
const CANONICAL_LOOKUP_TIMEOUT_MS = 4_000;

export class SearchEngine {
  private readonly metadata: MetadataService;
  private readonly health: SourceHealthTracker;
  private readonly catalog: TitleCatalog;

  constructor(
    private readonly sources: SourceAdapter[],
    private readonly config: TorrentXConfig,
    private readonly cache = new CacheService(config.cacheTtlMs),
    health?: SourceHealthTracker,
    catalog?: TitleCatalog,
  ) {
    this.metadata = new MetadataService(config);
    this.catalog = catalog ?? new CatalogService(config);
    this.health =
      health ??
      new SourceHealthTracker(undefined, {
        defaultTimeoutMs: config.sourceTimeoutMs,
      });
  }

  getSources(): readonly SourceAdapter[] {
    return this.sources;
  }

  getConfig(): TorrentXConfig {
    return this.config;
  }

  getHealthTracker(): SourceHealthTracker {
    return this.health;
  }

  /** The film/TV catalogue, for the guided picker in the UI. */
  getCatalog(): TitleCatalog {
    return this.catalog;
  }

  async search(
    query: string,
    options: SearchOptions = {},
    onProgress?: SearchProgressListener,
  ): Promise<SearchReport> {
    const startedAt = Date.now();
    const intent = inferSearchIntent(query, {
      ...(options.mediaType ? { mediaType: options.mediaType } : {}),
      ...(options.language ? { language: options.language } : {}),
    });
    const limit = Math.max(1, Math.min(options.limit ?? 100, 100));
    // A torrent with no seeders cannot download. Hiding those by default is
    // the whole point of the app: "not working" was the complaint. Sources
    // that cannot report health are exempt (see filter-service).
    const filters: SearchOptions = { minSeeders: 1, ...options };
    const cacheKey = JSON.stringify({ query: intent.query, intent, options: cacheableOptions(filters), limit });

    if (options.cache !== false) {
      const cached = await this.cache.get<CachedSearch>(cacheKey);
      if (cached) {
        const report: SearchReport = {
          query: intent.query,
          intent,
          results: cached.results,
          sources: cached.sources.map((source) => ({ ...source, cached: true })),
          durationMs: Date.now() - startedAt,
          cached: true,
        };
        onProgress?.({
          ...report,
          completedSources: cached.sources.length,
          totalSources: cached.sources.length,
        });
        return report;
      }
    }

    // Resolve what the query actually refers to (a film, a show, or nothing
    // catalogue-able) before fanning out. Sources then know the IMDb id, which
    // turns "the office" into a whole-series lookup on EZTV instead of a scan
    // of the newest 100 episodes of everything.
    const canonical = await this.resolveCanonical(intent, options);
    const requestIntent = withCanonical(intent, canonical);
    if (options.signal?.aborted) throw new DOMException("Search aborted", "AbortError");
    // Priority-based source scheduling: sort by intent relevance + learned reliability
    const pool = options.top
      ? this.sources.filter((source) => source.supportsTop)
      : this.sources;
    const effectiveType = intent.mediaType ?? typeFromCanonical(canonical);
    const selectedSources = pool
      .filter((source) => !options.source?.length || options.source.includes(source.id))
      // Skipping sources that cannot serve this media type is pure latency
      // savings: a film search no longer waits three seconds for a game-repack
      // site to answer a question it was never going to answer.
      .filter((source) =>
        options.source?.length ? true : servesMediaType(source, effectiveType),
      )
      .sort(
        (a, b) =>
          Number(intent.preferredSources.includes(b.id)) -
            Number(intent.preferredSources.includes(a.id)) ||
          this.health.getEffectiveReliability(b.id, b.reliability) -
            this.health.getEffectiveReliability(a.id, a.reliability),
      );

    onProgress?.({
      query: intent.query,
      intent: requestIntent,
      results: [],
      sources: [],
      durationMs: 0,
      cached: false,
      completedSources: 0,
      totalSources: selectedSources.length,
    });

    const rankNow = (raw: SearchResult[]) => {
      const filtered = this.relevanceGate(
        applyFilters(dedupeResults(raw), filters, { strictMediaType: Boolean(options.top) }),
        intent,
        canonical,
      );
      if (!options.top) return rankResults(filtered, requestIntent).slice(0, limit);
      // Browse mode keeps each source's own popularity order (see
      // interleaveBySource) instead of re-ranking by seeder count, and shows
      // one row per film rather than one per quality.
      return interleaveBySource(collapseByFilm(filtered)).slice(0, limit);
    };

    const completedRuns: Array<{ results: SearchResult[]; report: SourceRun }> = [];
    const runs = await this.runWithConcurrency(
      selectedSources,
      this.config.maxConcurrency,
      (source) =>
        this.runSource(source, {
          query: intent.query,
          intent: requestIntent,
          filters,
          limit,
          ...(options.top ? { top: options.top } : {}),
        }, options.sourceTimeoutMs, options.signal).then((run) => {
          completedRuns.push(run);
          const partialResults = rankNow(completedRuns.flatMap((item) => item.results));
          onProgress?.({
            query: intent.query,
            intent: requestIntent,
            results: partialResults,
            sources: completedRuns.map((item) => item.report),
            durationMs: Date.now() - startedAt,
            cached: false,
            completedSources: completedRuns.length,
            totalSources: selectedSources.length,
          });
          return run;
        }),
    );

    if (options.signal?.aborted) throw new DOMException("Search aborted", "AbortError");

    const rawResults = runs.flatMap((run) => run.results);
    let allResults = rawResults;
    let results = rankNow(rawResults);

    // Smart query expansion: if results are sparse, retry with simplified queries
    const blockedByVpn = runs.some((r) => r.report.error?.startsWith("VPN kill switch"));
    if (results.length < 3 && options.expandQuery !== false && !options.top && !blockedByVpn) {
      const expandedRaw = await this.searchWithExpansion(
        intent, filters, limit, selectedSources, options.signal,
      );
      if (expandedRaw.length > 0) {
        allResults = [...rawResults, ...expandedRaw];
        const expandedRanked = rankNow(allResults);
        if (expandedRanked.length > results.length) {
          results = expandedRanked;
        }
      }
    }

    // Cross-source consensus boost: torrents found on multiple sources are more likely alive
    results = this.applyConsensusBoost(results, allResults);
    // Boosting changes scores, so a search has to be re-sorted. Browse mode
    // keeps its interleaved source order instead.
    if (!options.top) {
      results.sort((a, b) => b.score - a.score || b.seeders - a.seeders);
    }

    if (options.enrich !== false) {
      results = await this.metadata.enrich(results, intent);
    }

    const sources = runs.map(({ report }) => report);
    if (options.cache !== false) {
      await this.cache.set(cacheKey, { results, sources }).catch(() => undefined);
    }

    // Persist health metrics periodically
    void this.health.save();

    const resolvedIntent = withCanonical(intent, canonical);
    const report: SearchReport = {
      query: intent.query,
      intent: resolvedIntent,
      results,
      sources,
      durationMs: Date.now() - startedAt,
      cached: false,
      ...(this.metadata.enrichmentFailures > 0
        ? { metadataFailures: this.metadata.enrichmentFailures }
        : {}),
    };
    onProgress?.({
      ...report,
      completedSources: sources.length,
      totalSources: selectedSources.length,
    });
    return report;
  }

  /**
   * Ask the catalogue what the query refers to. Bounded by a short timeout:
   * a slow or blocked metadata host must never delay the actual search by
   * more than a couple of seconds.
   */
  private async resolveCanonical(
    intent: SearchIntent,
    options: SearchOptions,
  ): Promise<CatalogTitle | undefined> {
    if (options.canonical) {
      const { imdbId, type, name, year } = options.canonical;
      return { imdbId, type, name, ...(year !== undefined ? { year } : {}) };
    }
    if (options.top || !intent.query.trim()) return undefined;
    if (intent.mediaType === "game" || intent.mediaType === "software") return undefined;
    if (options.signal?.aborted) return undefined;

    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), CANONICAL_LOOKUP_TIMEOUT_MS);
    // Cancelling the search (typing again, quitting) must cancel this too,
    // otherwise a stale lookup keeps a dead search alive.
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout.signal])
      : timeout.signal;
    // Look the title up as typed: the stripped query is for the sources, not
    // for the catalogue ("Squid Game" is a show, not a game).
    const catalogueQuery = intent.rawQuery ?? intent.query;
    try {
      return await this.catalog.best(catalogueQuery, intent.mediaType, signal);
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Drop results that share almost nothing with the query. Swarm health alone
   * is not relevance: a Windows activator called "KMS Matrix" has more seeders
   * than a 1999 film and would otherwise sit at the top of the list.
   */
  private relevanceGate(
    results: SearchResult[],
    intent: SearchIntent,
    canonical: CatalogTitle | undefined,
  ): SearchResult[] {
    // Content policy applies even to a bare browse: adult and deceptive
    // releases are hidden by default so the app is safe to hand to anyone.
    const allowed = results.filter(
      (result) => !isBlockedTitle(result.title, { blockAdult: this.config.blockAdult }),
    );
    // A bare browse (top listings) has no query to be relevant to.
    if (!intent.query.trim()) return allowed;
    return allowed.filter((result) => {
      // When the user explicitly chose a movie, drop TV episodes/season packs
      // (e.g. "The Simpsons S25E08 White Christmas Blues").
      if (canonical?.type === "movie" && looksLikeSeries(result.title)) return false;
      return isRelevant(result, intent.query, canonical?.name);
    });
  }

  /**
   * Cross-source consensus: if the same info hash appears on multiple sources,
   * it's much more likely to be a real, working torrent. Boost its score.
   *
   * The caller re-sorts after this, because boosting changes the scores. Browse
   * mode does not re-sort (it keeps the interleaved source order), so the sort
   * is not done here — doing it here silently undid the interleave and let one
   * high-seeder source take over the whole browse page.
   */
  private applyConsensusBoost(results: SearchResult[], allResults: SearchResult[]): SearchResult[] {
    // Count how many distinct sources have each info hash
    const hashSourceCount = new Map<string, Set<string>>();
    for (const r of allResults) {
      const hash = infoHashFromMagnet(r.magnetUri);
      if (!hash) continue;
      if (!hashSourceCount.has(hash)) hashSourceCount.set(hash, new Set());
      hashSourceCount.get(hash)!.add(r.source);
    }

    return results.map((r) => {
      const hash = infoHashFromMagnet(r.magnetUri);
      if (!hash) return r;
      const sourceCount = hashSourceCount.get(hash)?.size ?? 1;
      if (sourceCount <= 1) return r;
      // Boost: +4 per additional source confirming this torrent exists
      const boost = (sourceCount - 1) * 4;
      return { ...r, score: Number((r.score + boost).toFixed(2)) };
    });
  }

  /**
   * Smart query expansion: when initial results are sparse, try simplified
   * versions of the query (strip quality tags, remove year, etc.). Returns
   * raw (unranked) results; the caller merges and re-ranks them.
   */
  private async searchWithExpansion(
    intent: SearchIntent,
    filters: SearchOptions,
    limit: number,
    prioritySources: readonly SourceAdapter[],
    signal?: AbortSignal,
  ): Promise<SearchResult[]> {
    const alternatives = expandQuery(intent);
    if (alternatives.length === 0) return [];

    const allExpanded: SearchResult[] = [];
    for (const altQuery of alternatives) {
      if (signal?.aborted) break;
      const altIntent = { ...intent, query: altQuery };
      const runs = await Promise.all(
        prioritySources.slice(0, 6) // Only query top sources for expansion to save time
          .map((source) =>
            this.runSource(source, {
              query: altQuery,
              intent: altIntent,
              filters,
              limit,
            }, filters.sourceTimeoutMs, signal),
          ),
      );
      allExpanded.push(...runs.flatMap((r) => r.results));
      // Stop early if we found enough
      if (allExpanded.length >= limit) break;
    }

    return allExpanded;
  }

  /**
   * Run `task` over `items` with at most `concurrency` in flight at once,
   * preserving the input order in the output. Sources are scheduled in
   * priority order, so the cap favours the highest-priority sources.
   */
  private async runWithConcurrency<T, R>(
    items: readonly T[],
    concurrency: number,
    task: (item: T) => Promise<R>,
  ): Promise<R[]> {
    const effective = Math.max(1, Math.min(concurrency, items.length || 1));
    const results = new Array<R>(items.length);
    let nextIndex = 0;

    const workers = Array.from({ length: effective }, async () => {
      while (true) {
        const index = nextIndex++;
        if (index >= items.length) return;
        results[index] = await task(items[index]!);
      }
    });

    await Promise.all(workers);
    return results;
  }

  private async runSource(
    source: SourceAdapter,
    request: Omit<SearchRequest, "signal">,
    userTimeoutMs: number | undefined,
    signal?: AbortSignal,
  ): Promise<{ results: SearchResult[]; report: SourceRun }> {
    // Never hand an already-cancelled search to an adapter: some adapters only
    // observe the signal through an abort listener, and a listener added to an
    // already-aborted signal never fires — the run would hang until timeout.
    if (signal?.aborted) {
      return {
        results: [],
        report: {
          source: source.id,
          durationMs: 0,
          resultCount: 0,
          cached: false,
          error: "Cancelled",
          failureKind: "cancelled",
        },
      };
    }

    const startedAt = Date.now();
    const controller = new AbortController();
    let timedOut = false;

    // Adaptive timeout: historical performance (3–15s) wins unless the user
    // explicitly overrode the per-source timeout on this invocation.
    const baseTimeoutMs =
      userTimeoutMs ?? this.health.getTimeout(source.id, this.config.sourceTimeoutMs);
    const timeoutMs = Math.max(baseTimeoutMs, this.config.timeoutFloorMs ?? 0);

    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    // A listener added to an already-aborted signal never fires: cancel now
    // so the run is reported as cancelled instead of running to a timeout.
    if (signal?.aborted) controller.abort();

    try {
      const results = await source.search({ ...request, signal: controller.signal });
      const durationMs = Date.now() - startedAt;

      // Record success for adaptive learning
      this.health.recordSuccess(source.id, durationMs);

      return {
        results,
        report: {
          source: source.id,
          durationMs,
          resultCount: results.length,
          cached: false,
        },
      };
    } catch (error) {
      const failure = describeSourceFailure(error, timedOut);

      // Record failure for adaptive learning — but never when the run was
      // cancelled or blocked by the local VPN kill switch.
      if (failure.kind !== "cancelled" && !(error instanceof VpnKillSwitchError)) {
        this.health.recordFailure(source.id, { timedOut: failure.kind === "timeout" });
      }

      return {
        results: [],
        report: {
          source: source.id,
          durationMs: Date.now() - startedAt,
          resultCount: 0,
          cached: false,
          error: failure.message,
          failureKind: failure.kind,
        },
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }
}

function cacheableOptions(options: SearchOptions): object {
  const {
    cache: _cache,
    sourceTimeoutMs: _sourceTimeoutMs,
    signal: _signal,
    expandQuery: _expandQuery,
    ...cacheable
  } = options;
  return cacheable;
}

/**
 * Fold the resolved catalogue title into the ranking intent. Everything that
 * scores results reads this, so a query for "matrix" ranks releases of
 * "The Matrix" above unrelated files that merely contain the word.
 *
 * The source query also becomes the canonical title: once we know the user
 * means "Game of Thrones", searching for exactly that is strictly better than
 * searching for whatever was typed (which may have had a media word stripped
 * out of it, or a misspelling in it).
 */
function withCanonical(intent: SearchIntent, canonical: CatalogTitle | undefined): SearchIntent {
  if (!canonical) return intent;
  const searchableName = canonical.name.trim();
  return {
    ...intent,
    // A resolved film or show overrides a media type guessed from the words
    // in the query: "Squid Game" is a series, not a game.
    ...(canonical.type === "series" ? { mediaType: "tv" as const } : { mediaType: "movie" as const }),
    ...(searchableName ? { query: searchableName } : {}),
    canonicalTitle: canonical.name,
    canonicalType: canonical.type,
    canonicalImdbId: canonical.imdbId,
    ...(canonical.year !== undefined ? { canonicalYear: canonical.year } : {}),
  };
}

/** The media type a resolved catalogue entry implies. */
function typeFromCanonical(canonical: CatalogTitle | undefined): MediaType | undefined {
  if (!canonical) return undefined;
  return canonical.type === "series" ? "tv" : "movie";
}

/**
 * Whether a source can plausibly answer for this media type.
 *
 * General-purpose indexes advertise every type (they include "other"); a
 * single-purpose site (a game-repack blog, an anime feed, a TV-only index)
 * advertises just its own, which is exactly the signal used to skip it.
 */
function servesMediaType(source: SourceAdapter, mediaType: MediaType | undefined): boolean {
  if (!mediaType || mediaType === "other") return true;
  const types: readonly MediaType[] = source.mediaTypes;
  return types.includes(mediaType) || types.includes("other");
}

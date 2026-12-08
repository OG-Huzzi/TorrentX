import type { SearchRequest, SearchResult, SourceAdapter } from "../types/search.js";
import type { HttpClient } from "../services/http-client.js";
import { buildMagnet } from "../utils/magnet.js";
import { TORRENTS_CSV_HOSTS } from "./mirrors.js";
import { createResult, raceMirrors } from "./source-utils.js";

/** torrents-csv /service/search payload. */
export interface TorrentsCsvResponse {
  torrents?: Array<{
    infohash?: string;
    name?: string;
    size_bytes?: number;
    created_unix?: number;
    seeders?: number;
    leechers?: number;
    completed?: number;
  }>;
}

const TORRENTS_CSV_ID = "torrents-csv";
/**
 * torrents-csv is a continuously crawled public dump of the largest indexes.
 * It stores live seeder/leecher counts, so its rows are trustworthy swarm
 * health signals rather than guesses.
 */
const TORRENTS_CSV_RELIABILITY = 0.8;

/** Exported for fixture-based parser tests. */
export function mapTorrentsCsvResults(
  payload: TorrentsCsvResponse,
  limit: number,
): SearchResult[] {
  const seen = new Set<string>();
  const results: SearchResult[] = [];

  for (const item of payload.torrents ?? []) {
    const hash = item.infohash?.toLowerCase();
    if (!hash || !/^[a-f0-9]{40}$/.test(hash) || seen.has(hash)) continue;
    const name = item.name?.trim();
    if (!name) continue;
    seen.add(hash);

    results.push(
      createResult({
        title: name,
        source: TORRENTS_CSV_ID,
        sourceReliability: TORRENTS_CSV_RELIABILITY,
        sourceId: hash,
        magnetUri: buildMagnet(hash, name),
        sizeBytes: item.size_bytes,
        seeders: item.seeders,
        leechers: item.leechers,
        uploadedAt:
          item.created_unix && item.created_unix > 0
            ? new Date(item.created_unix * 1000).toISOString()
            : undefined,
      }),
    );

    if (results.length >= limit) break;
  }

  return results;
}

/**
 * The torrents-csv index: a fast JSON service over a large crawled catalogue.
 * No HTML parsing, no bot walls, and every row arrives with its swarm counts.
 */
export class TorrentsCsvAdapter implements SourceAdapter {
  readonly id = TORRENTS_CSV_ID;
  readonly name = "Torrents CSV";
  readonly reliability = TORRENTS_CSV_RELIABILITY;
  readonly mediaTypes = ["movie", "tv", "anime", "game", "software", "documentary", "other"] as const;
  readonly regions = ["global", "usa", "india", "europe"] as const;

  constructor(private readonly http: HttpClient) {}

  async search(request: SearchRequest): Promise<SearchResult[]> {
    if (request.top) return [];

    return raceMirrors(
      TORRENTS_CSV_HOSTS,
      async (host, signal) => {
        const url = new URL(`https://${host}/service/search`);
        url.searchParams.set("q", request.intent.query);
        const payload = await this.http.json<TorrentsCsvResponse>(url.toString(), signal);
        return mapTorrentsCsvResults(payload, request.limit * 2);
      },
      request.signal,
      { isEmpty: (results) => results.length === 0 },
    );
  }
}

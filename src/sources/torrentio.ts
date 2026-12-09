import type { MediaType, SearchRequest, SearchResult, SourceAdapter } from "../types/search.js";
import type { HttpClient } from "../services/http-client.js";
import { isMultiWorkPack } from "../services/release-tiers.js";
import { buildMagnet } from "../utils/magnet.js";
import { stripControlChars } from "../utils/text.js";
import { CinemetaClient, type CatalogTitle } from "./cinemeta.js";
import { TORRENTIO_HOSTS } from "./mirrors.js";
import { createResult, raceMirrors } from "./source-utils.js";

/** One stream entry from a Torrentio addon response. */
export interface TorrentioStream {
  name?: string;
  title?: string;
  infoHash?: string;
  fileIdx?: number;
  behaviorHints?: { filename?: string; bingeGroup?: string };
  sources?: string[];
}

export interface TorrentioResponse {
  streams?: TorrentioStream[];
}

const TORRENTIO_ID = "torrentio";
/**
 * Torrentio reports live seeder counts straight from the trackers it
 * aggregates, so a result it returns is almost always downloadable — that is
 * exactly the failure mode this adapter exists to fix.
 */
const TORRENTIO_RELIABILITY = 0.9;

/** Indexers whose releases are effectively always genuine. */
const TRUSTED_PROVIDERS = new Set([
  "yts",
  "thepiratebay",
  "1337x",
  "rarbg",
  "torrentgalaxy",
  "eztv",
  "nyaasi",
  "magnetdl",
  "glodls",
  "torrent9",
  "rutor",
]);

/** How many catalogue matches to query per search (more = slower, broader). */
const MAX_TITLES = 3;
/** Hard cap on streams accepted per title so a 500-stream film stays snappy. */
const MAX_STREAMS_PER_TITLE = 220;

interface ParsedStreamMeta {
  name: string;
  seeders: number;
  sizeBytes?: number;
  provider?: string;
  quality?: string | undefined;
}

/**
 * Torrentio packs the interesting facts into the stream `title` string:
 *
 *   "Dune 2021 2160p WEBRip\n👤 499 💾 6.93 GB ⚙️ YTS"
 *
 * and the quality bucket into `name`:
 *
 *   "Torrentio\n4k HDR"
 *
 * Some entries append a flags line (e.g. "🇬🇧 / 🇷🇺"). This parser is
 * exported so it can be tested without the network.
 */
export function parseTorrentioStream(stream: TorrentioStream): ParsedStreamMeta {
  // Split FIRST, then strip. stripControlChars turns newlines into spaces, so
  // stripping the whole string first collapsed every line into one and the
  // release name was always lost.
  const lines = (stream.title ?? "")
    .split("\n")
    .map((line) => stripControlChars(line).trim())
    .filter(Boolean);

  const statsLine = lines.find((line) => line.includes("👤") || line.includes("💾")) ?? "";
  const nameLine = lines.find((line) => line !== statsLine && !isFlagsLine(line)) ?? "";

  const seeders = toNumber(statsLine.match(/👤\s*([\d,.]+)/)?.[1]);
  const sizeBytes = parseStreamSize(statsLine.match(/💾\s*([\d.,]+)\s*([KMGT]i?B)/i));
  const provider = cleanProvider(statsLine.match(/⚙️\s*(.+)$/)?.[1]);

  const qualityLine = (stream.name ?? "")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !/^torrentio$/i.test(line));

  const filename = stream.behaviorHints?.filename;

  return {
    name: sanitizeStreamName(nameLine || filename || ""),
    seeders,
    ...(sizeBytes !== undefined ? { sizeBytes } : {}),
    ...(provider ? { provider } : {}),
    ...(qualityLine ? { quality: normalizeTorrentioQuality(qualityLine) } : {}),
  };
}

/** A line that is nothing but language flags, e.g. "🇬🇧 / 🇷🇺". */
function isFlagsLine(line: string): boolean {
  const withoutFlags = line.replace(/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}]/gu, "");
  return withoutFlags.replace(/[\s/|,·—-]/g, "").length === 0;
}

/** Provider names arrive with flag glyphs and stray separators attached. */
function cleanProvider(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = stripControlChars(value)
    .replace(/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/[|/\\·—–-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || undefined;
}

/**
 * Map a Torrentio quality bucket ("4k HDR", "1080p", "CAM", "SCR"…) onto the
 * canonical quality vocabulary the ranking/filters understand.
 */
export function normalizeTorrentioQuality(value: string): string | undefined {
  const lower = value.toLowerCase();
  if (/cam|camrip|hdcam/.test(lower)) return "CAM";
  if (/\bts\b|telesync|hdts/.test(lower)) return "TS";
  if (/\bscr\b|screener|dvdscr/.test(lower)) return "SCR";
  if (/\br5\b/.test(lower)) return "R5";
  if (/4k|2160|uhd/.test(lower)) return "2160p";
  if (/1080/.test(lower)) return "1080p";
  if (/720/.test(lower)) return "720p";
  if (/480|sd/.test(lower)) return "480p";
  return undefined;
}

/**
 * Turn Torrentio streams into TorrentX results. Exported for parser tests.
 */
export function mapTorrentioStreams(
  streams: TorrentioStream[],
  title: CatalogTitle,
  limit: number,
): SearchResult[] {
  const seen = new Set<string>();
  const results: SearchResult[] = [];

  for (const stream of streams) {
    const hash = stream.infoHash?.toLowerCase();
    if (!hash || !/^[a-f0-9]{40}$/.test(hash)) continue;
    // One row per torrent: the same hash is listed once per file index.
    if (seen.has(hash)) continue;
    seen.add(hash);

    const meta = parseTorrentioStream(stream);
    const displayName = meta.name || title.name;
    const provider = meta.provider?.toLowerCase();
    const trusted = provider ? TRUSTED_PROVIDERS.has(provider) : true;

    results.push(
      createResult({
        title: buildDisplayTitle(displayName, title),
        source: TORRENTIO_ID,
        sourceReliability: TORRENTIO_RELIABILITY,
        sourceId: hash,
        magnetUri: buildMagnet(hash, displayName),
        sizeBytes: meta.sizeBytes,
        seeders: meta.seeders,
        leechers: 0,
        quality: meta.quality,
        mediaType: title.type === "series" ? "tv" : "movie",
        trusted,
      }),
    );

    if (results.length >= limit) break;
  }

  return results;
}

/** Give each row a name a person can read: "Dune (2021) · 2160p · YTS". */
function buildDisplayTitle(streamName: string, title: CatalogTitle): string {
  const label = title.year ? `${title.name} (${title.year})` : title.name;
  const cleaned = streamName.replace(/\s+/g, " ").trim();
  if (!cleaned) return label;
  if (cleaned.toLowerCase().includes(title.name.toLowerCase().slice(0, 12))) {
    return cleaned;
  }
  // Never disguise a multi-film compilation pack (e.g. "Christmas Movies
  // and Specials (100 videos)") by prepending the resolved film's title.
  if (isMultiWorkPack(cleaned)) return cleaned;
  return `${label} ${cleaned}`;
}

function sanitizeStreamName(value: string): string {
  return stripControlChars(value)
    .replace(/\[?\[?torrentio\]?\]?/gi, "")
    .replace(/^[-\s|]+|[-\s|]+$/g, "")
    .trim();
}

function parseStreamSize(match: RegExpMatchArray | null): number | undefined {
  if (!match) return undefined;
  const amount = Number(match[1]?.replace(",", "."));
  if (!Number.isFinite(amount)) return undefined;
  const unit = match[2]!.toLowerCase();
  const multiplier =
    unit.startsWith("t") ? 1e12 : unit.startsWith("g") ? 1e9 : unit.startsWith("m") ? 1e6 : 1e3;
  return Math.round(amount * multiplier);
}

function toNumber(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/**
 * Torrentio is a Stremio addon that fans one request out to ~17 indexers
 * (YTS, ThePirateBay, 1337x, RARBG, TorrentGalaxy, Rutracker, Nyaa, MagnetDL,
 * Torrent9, Rutor, EXT, …) and returns every matching torrent with a live
 * seeder count. Addressing it by IMDb id instead of free text is what makes
 * the results clean: no near-miss films, no unrelated junk.
 */
export class TorrentioAdapter implements SourceAdapter {
  readonly id = TORRENTIO_ID;
  readonly name = "Torrentio (17 indexers)";
  readonly reliability = TORRENTIO_RELIABILITY;
  readonly mediaTypes = ["movie", "tv", "anime", "documentary"] as const;
  readonly regions = ["global", "usa", "india", "japan", "korea", "china", "europe"] as const;

  private readonly catalog: CinemetaClient;

  constructor(private readonly http: HttpClient) {
    this.catalog = new CinemetaClient(http);
  }

  async search(request: SearchRequest): Promise<SearchResult[]> {
    if (request.top) return [];
    const wanted = mediaTypeToCatalogTypes(request.intent.mediaType);
    if (wanted.length === 0) return [];

    // The search engine has usually already resolved the exact work, in which
    // case there is nothing left to guess: ask for that one title.
    const titles = await this.resolveTitles(request, wanted);
    if (titles.length === 0) return [];

    const perTitle = Math.max(
      20,
      Math.ceil((request.limit * 4) / Math.max(1, titles.length)),
    );
    const settled = await Promise.all(
      titles.map((title) =>
        this.fetchStreams(title, request.signal)
          .then((streams) =>
            mapTorrentioStreams(streams, title, Math.min(MAX_STREAMS_PER_TITLE, perTitle)),
          )
          .catch(() => [] as SearchResult[]),
      ),
    );

    return settled.flat();
  }

  private async resolveTitles(
    request: SearchRequest,
    wanted: ReadonlyArray<"movie" | "series">,
  ): Promise<CatalogTitle[]> {
    const imdbId = request.intent.canonicalImdbId;
    const canonicalName = request.intent.canonicalTitle;
    if (imdbId && canonicalName) {
      return [
        {
          imdbId,
          type: request.intent.canonicalType === "series" ? "series" : "movie",
          name: canonicalName,
          ...(request.intent.canonicalYear !== undefined
            ? { year: request.intent.canonicalYear }
            : {}),
        },
      ];
    }

    return this.catalog.searchTitles(request.intent.query, {
      types: wanted,
      limit: MAX_TITLES,
      ...(request.signal ? { signal: request.signal } : {}),
    });
  }

  private async fetchStreams(
    title: CatalogTitle,
    signal?: AbortSignal,
  ): Promise<TorrentioStream[]> {
    const path =
      title.type === "series"
        ? `stream/series/${title.imdbId}.json`
        : `stream/movie/${title.imdbId}.json`;

    const payload = await raceMirrors(
      TORRENTIO_HOSTS,
      (host, mirrorSignal) => this.http.json<TorrentioResponse>(`https://${host}/${path}`, mirrorSignal),
      signal,
      { isEmpty: (payload) => (payload.streams?.length ?? 0) === 0 },
    );
    return payload.streams ?? [];
  }
}

function mediaTypeToCatalogTypes(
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

import type { CatalogTitle } from "../sources/cinemeta.js";
import type { CanonicalChoice, MediaType, SearchResult } from "../types/search.js";
import { infoHashFromMagnet } from "../utils/magnet.js";
import { stripControlChars } from "../utils/text.js";

export interface TorznabQueryParams {
  t: "caps" | "search" | "movie" | "tvsearch";
  q?: string;
  cat?: string;
  imdbId?: string;
  season?: string;
  ep?: string;
  limit: number;
  offset: number;
}

export interface TorznabPlan {
  query: string;
  mediaType?: MediaType;
  canonical?: CanonicalChoice;
  isConnectionTest: boolean;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/**
 * Strip characters forbidden by XML 1.0 (beyond common ASCII control chars)
 * and escape XML special entities.
 */
export function escapeXml(value: unknown): string {
  const str = typeof value === "string" ? value : value == null ? "" : String(value);
  const withoutForbidden = str.replace(
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,
    "",
  );
  const cleaned = stripControlChars(withoutForbidden);
  return cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Normalise a Torznab `imdbid` parameter (`1160419` or `tt1160419`) to `tt...`.
 */
export function normalizeImdbId(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return undefined;
  const digits = trimmed.startsWith("tt") ? trimmed.slice(2) : trimmed;
  if (!/^\d{5,10}$/.test(digits)) return undefined;
  return `tt${digits}`;
}

/**
 * Derive a primary MediaType when `t` or `cat` points unambiguously to one type.
 */
export function resolveTorznabMediaType(
  t: TorznabQueryParams["t"],
  catParam?: string,
): MediaType | undefined {
  if (t === "movie") return "movie";
  if (t === "tvsearch") {
    if (catParam?.split(",").some((c) => c.trim() === "5070")) {
      return "anime";
    }
    return "tv";
  }

  if (!catParam) return undefined;
  const cats = catParam
    .split(",")
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((num) => Number.isFinite(num));
  if (cats.length === 0) return undefined;

  const detected = new Set<MediaType>();
  for (const cat of cats) {
    if (cat === 5070) {
      detected.add("anime");
    } else if (cat >= 2000 && cat < 3000) {
      detected.add("movie");
    } else if (cat >= 5000 && cat < 6000) {
      detected.add("tv");
    } else if (cat === 4050) {
      detected.add("game");
    } else if (cat >= 4000 && cat < 5000) {
      detected.add("software");
    }
  }

  if (detected.size === 1) {
    return detected.values().next().value;
  }
  return undefined;
}

/**
 * Map a SearchResult to Torznab numeric category IDs (parent + subcategory).
 */
export function mapResultToCategories(result: SearchResult): number[] {
  const quality = result.quality?.toLowerCase() ?? "";
  const isUhd = quality === "2160p" || quality === "4k";
  const isHd = quality === "1080p" || quality === "720p";

  switch (result.mediaType) {
    case "movie":
      return [2000, isUhd ? 2045 : isHd ? 2040 : 2030];
    case "tv":
    case "documentary":
      return [5000, isUhd ? 5045 : isHd ? 5040 : 5030];
    case "anime":
      return [5000, 5070];
    case "game":
      return [4000, 4050];
    case "software":
      return [4000];
    default:
      return [8000];
  }
}

function formatEpisodeTag(season?: string, ep?: string): string {
  const cleanSeason = season?.trim();
  const cleanEp = ep?.trim();
  if (!cleanSeason || !/^\d+$/.test(cleanSeason)) return "";
  const s = cleanSeason.padStart(2, "0");
  if (cleanEp && /^\d+$/.test(cleanEp)) {
    return `S${s}E${cleanEp.padStart(2, "0")}`;
  }
  return `S${s}`;
}

/**
 * Translate a Torznab request + optional IMDb catalogue resolution into a
 * SearchEngine query and options.
 */
export function buildTorznabPlan(
  params: TorznabQueryParams,
  resolvedTitle?: CatalogTitle,
): TorznabPlan {
  const mediaType = resolveTorznabMediaType(params.t, params.cat);
  const rawQuery = params.q?.trim() ?? "";
  const epTag = formatEpisodeTag(params.season, params.ep);

  let query = rawQuery;
  if (!query && resolvedTitle) {
    query = resolvedTitle.name;
  }

  if (epTag && query && !new RegExp(`\\b${epTag}\\b`, "i").test(query)) {
    query = `${query} ${epTag}`;
  }

  const canonical: CanonicalChoice | undefined = resolvedTitle
    ? {
        imdbId: resolvedTitle.imdbId,
        type: resolvedTitle.type,
        name: resolvedTitle.name,
        ...(resolvedTitle.year !== undefined ? { year: resolvedTitle.year } : {}),
      }
    : undefined;

  const isConnectionTest = !query && !canonical;

  return {
    query,
    ...(mediaType ? { mediaType } : {}),
    ...(canonical ? { canonical } : {}),
    isConnectionTest,
  };
}

export function parsePositiveInt(raw: string | null, fallback: number, max?: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return max !== undefined ? Math.min(parsed, max) : parsed;
}

export function clampTorznabLimit(raw: string | null): number {
  const parsed = parsePositiveInt(raw, DEFAULT_LIMIT, MAX_LIMIT);
  return parsed <= 0 ? DEFAULT_LIMIT : parsed;
}

/**
 * Format the Torznab `?t=caps` capabilities XML response expected by Prowlarr,
 * Sonarr, and Radarr when configuring or testing a generic Torznab indexer.
 */
export function formatTorznabCaps(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<caps>",
    '  <server version="1.0" title="TorrentX" strapline="Terminal torrent aggregator" />',
    `  <limits max="${MAX_LIMIT}" default="${DEFAULT_LIMIT}" />`,
    "  <searching>",
    '    <search available="yes" supportedParams="q" />',
    '    <tv-search available="yes" supportedParams="q,season,ep,imdbid" />',
    '    <movie-search available="yes" supportedParams="q,imdbid" />',
    "  </searching>",
    "  <categories>",
    '    <category id="2000" name="Movies">',
    '      <subcat id="2030" name="Movies/SD" />',
    '      <subcat id="2040" name="Movies/HD" />',
    '      <subcat id="2045" name="Movies/UHD" />',
    "    </category>",
    '    <category id="4000" name="PC">',
    '      <subcat id="4050" name="PC/Games" />',
    "    </category>",
    '    <category id="5000" name="TV">',
    '      <subcat id="5030" name="TV/SD" />',
    '      <subcat id="5040" name="TV/HD" />',
    '      <subcat id="5045" name="TV/UHD" />',
    '      <subcat id="5070" name="TV/Anime" />',
    "    </category>",
    '    <category id="8000" name="Other" />',
    "  </categories>",
    "</caps>",
  ].join("\n");
}

export function formatTorznabError(code: number, description: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<error code="${code}" description="${escapeXml(description)}" />`,
  ].join("\n");
}

function toRfc2822Date(raw?: string): string {
  if (raw) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toUTCString();
    }
  }
  return new Date().toUTCString();
}

/**
 * Render search results as a Torznab-compatible RSS 2.0 XML document.
 */
export function formatTorznabResults(
  results: readonly SearchResult[],
  options: { offset?: number; limit?: number } = {},
): string {
  const offset = Math.max(0, options.offset ?? 0);
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_LIMIT, MAX_LIMIT));
  const downloadable = results.filter((r) => Boolean(r.magnetUri || r.torrentUrl));
  const slice = downloadable.slice(offset, offset + limit);

  const itemsXml = slice.map((result) => {
    const downloadUri = result.magnetUri ?? result.torrentUrl ?? "";
    const infoUrl = result.detailsUrl ?? downloadUri;
    const sizeBytes = Math.max(0, Math.round(result.sizeBytes ?? 0));
    const seeders = Math.max(0, result.seeders);
    const peers = Math.max(seeders, seeders + Math.max(0, result.leechers));
    const categories = mapResultToCategories(result);
    const infoHash = infoHashFromMagnet(result.magnetUri);
    const guid = infoHash ?? result.id;

    const attrs = [
      ...categories.map((cat) => `      <torznab:attr name="category" value="${cat}" />`),
      `      <torznab:attr name="size" value="${sizeBytes}" />`,
      `      <torznab:attr name="seeders" value="${seeders}" />`,
      `      <torznab:attr name="peers" value="${peers}" />`,
    ];
    if (infoHash) {
      attrs.push(`      <torznab:attr name="infohash" value="${escapeXml(infoHash)}" />`);
    }
    if (result.magnetUri) {
      attrs.push(
        `      <torznab:attr name="magneturl" value="${escapeXml(result.magnetUri)}" />`,
      );
    }

    return [
      "    <item>",
      `      <title>${escapeXml(result.title)}</title>`,
      `      <guid isPermaLink="false">${escapeXml(guid)}</guid>`,
      `      <link>${escapeXml(downloadUri)}</link>`,
      `      <comments>${escapeXml(infoUrl)}</comments>`,
      `      <pubDate>${escapeXml(toRfc2822Date(result.uploadedAt))}</pubDate>`,
      `      <size>${sizeBytes}</size>`,
      `      <enclosure url="${escapeXml(downloadUri)}" length="${sizeBytes}" type="application/x-bittorrent" />`,
      ...attrs,
      "    </item>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:torznab="http://torznab.com/schemas/2015/feed">',
    "  <channel>",
    "    <title>TorrentX</title>",
    "    <description>TorrentX Torznab Indexer</description>",
    `    <torznab:response offset="${offset}" total="${downloadable.length}" />`,
    ...itemsXml,
    "  </channel>",
    "</rss>",
  ].join("\n");
}

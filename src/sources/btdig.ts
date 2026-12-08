import type { SearchRequest, SearchResult, SourceAdapter } from "../types/search.js";
import type { HttpClient } from "../services/http-client.js";
import { buildMagnet } from "../utils/magnet.js";
import { decodeEntities, stripControlChars } from "../utils/text.js";
import { BTDIG_HOSTS } from "./mirrors.js";
import { createResult, raceMirrors } from "./source-utils.js";

const BTDIG_ID = "btdig";
/**
 * BTDigg indexes the BitTorrent DHT itself, so it can surface torrents no
 * tracker lists any more — the long tail of older and rare films. It does not
 * publish seeder counts, so its rows are marked `seedersUnknown` and ranked as
 * discovery candidates rather than as verified swarms.
 */
const BTDIG_RELIABILITY = 0.62;

export interface BtdigRow {
  infoHash: string;
  name: string;
  sizeBytes?: number;
  uploadedAt?: string;
  magnetUri?: string;
}

/**
 * Parse one BTDigg search page. Exported for fixture-based tests: the markup
 * is a table of `.one_result` rows, each holding a name link that carries the
 * info hash in its path, a size span, an age span and a magnet anchor.
 */
export function parseBtdigPage(html: string, limit: number): BtdigRow[] {
  const rows: BtdigRow[] = [];
  const chunks = html.split('class="one_result"').slice(1);

  for (const chunk of chunks) {
    if (rows.length >= limit) break;

    const link = chunk.match(
      /class="torrent_name"[^>]*>\s*<a[^>]*href="[^"]*?\/([0-9a-fA-F]{40})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/,
    );
    if (!link?.[1]) continue;

    const infoHash = link[1].toLowerCase();
    const name = stripControlChars(decodeEntities(stripTags(link[2] ?? ""))).trim();
    if (!name) continue;

    const sizeMatch = chunk.match(/class="torrent_size"[^>]*>([\d.,]+)\s*([KMGT]?i?B)/i);
    const sizeBytes = sizeMatch ? toBytes(sizeMatch[1]!, sizeMatch[2]!) : undefined;

    const ageMatch = chunk.match(/class="torrent_age"[^>]*>([^<]+)</);
    const uploadedAt = ageMatch ? ageToIso(ageMatch[1]!) : undefined;

    const magnet = chunk.match(/href="(magnet:\?[^"]+)"/);

    rows.push({
      infoHash,
      name,
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      ...(uploadedAt ? { uploadedAt } : {}),
      ...(magnet?.[1] ? { magnetUri: decodeEntities(magnet[1]) } : {}),
    });
  }

  return rows;
}

export function mapBtdigRows(rows: BtdigRow[], limit: number): SearchResult[] {
  return rows.slice(0, limit).map((row) =>
    createResult({
      title: row.name,
      source: BTDIG_ID,
      sourceReliability: BTDIG_RELIABILITY,
      sourceId: row.infoHash,
      detailsUrl: `https://${BTDIG_HOSTS[0]}/${row.infoHash}/`,
      magnetUri: row.magnetUri ?? buildMagnet(row.infoHash, row.name),
      sizeBytes: row.sizeBytes,
      seeders: 0,
      leechers: 0,
      uploadedAt: row.uploadedAt,
      trusted: false,
      seedersUnknown: true,
    }),
  );
}

/**
 * BTDigg's DHT index: the broadest net TorrentX casts. Because it reports no
 * seeder counts its rows never outrank a live tracker swarm, but they are how
 * an obscure or delisted film still shows up at all.
 */
export class BtdigAdapter implements SourceAdapter {
  readonly id = BTDIG_ID;
  readonly name = "BTDigg (DHT)";
  readonly reliability = BTDIG_RELIABILITY;
  readonly mediaTypes = ["movie", "tv", "anime", "game", "software", "documentary", "other"] as const;
  readonly regions = ["global", "usa", "india", "japan", "korea", "china", "europe"] as const;

  constructor(private readonly http: HttpClient) {}

  async search(request: SearchRequest): Promise<SearchResult[]> {
    if (request.top) return [];

    return raceMirrors(
      BTDIG_HOSTS,
      async (host, signal) => {
        const url = new URL(`https://${host}/search`);
        url.searchParams.set("q", request.intent.query);
        const html = await this.http.text(url.toString(), signal);
        const rows = parseBtdigPage(html, Math.min(60, request.limit * 2));
        return mapBtdigRows(rows, request.limit * 2);
      },
      request.signal,
      { isEmpty: (results) => results.length === 0 },
    );
  }
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, "");
}

function toBytes(amount: string, unit: string): number | undefined {
  const value = Number(amount.replace(",", "."));
  if (!Number.isFinite(value)) return undefined;
  const key = unit.toLowerCase();
  const multiplier = key.startsWith("t")
    ? 1e12
    : key.startsWith("g")
      ? 1e9
      : key.startsWith("m")
        ? 1e6
        : key.startsWith("k")
          ? 1e3
          : 1;
  return Math.round(value * multiplier);
}

const AGE_UNITS: Record<string, number> = {
  년: 365 * 86_400_000,
  개월: 30 * 86_400_000,
  달: 30 * 86_400_000,
  일: 86_400_000,
  시간: 3_600_000,
  분: 60_000,
  year: 365 * 86_400_000,
  years: 365 * 86_400_000,
  month: 30 * 86_400_000,
  months: 30 * 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  hour: 3_600_000,
  hours: 3_600_000,
  minute: 60_000,
  minutes: 60_000,
};

/**
 * BTDigg renders ages as localized prose ("10년 전 발견", "3 days ago").
 * Anything unrecognised is left undated rather than guessed.
 */
export function ageToIso(text: string, now = Date.now()): string | undefined {
  const match = text.trim().match(/(\d+)\s*([가-힣]+|[a-z]+)/i);
  if (!match?.[1]) return undefined;
  const unitMs = AGE_UNITS[match[2]!.toLowerCase()];
  if (!unitMs) return undefined;
  const age = Number(match[1]) * unitMs;
  return new Date(now - age).toISOString();
}

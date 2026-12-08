import type { MediaType, Region, SearchIntent } from "../types/search.js";
import { escapeRegExp } from "../utils/text.js";

/**
 * Words that are unambiguously commands, never part of a title. These are
 * safe to strip wherever they lead the query.
 */
const STRONG_COMMAND_ALIASES: Record<string, MediaType> = {
  anime: "anime",
  kdrama: "tv",
  tv: "tv",
  bollywood: "movie",
  hollywood: "movie",
  documentary: "documentary",
  software: "software",
};

/**
 * Words that are also ordinary English, so they are only a command when they
 * lead the query *and* are followed by a real title word. "movie dune" is a
 * command; "Game of Thrones" and "Squid Game" are titles.
 */
const WEAK_COMMAND_ALIASES: Record<string, MediaType> = {
  movie: "movie",
  film: "movie",
  show: "tv",
  series: "tv",
  game: "game",
  games: "game",
};

/** Words that continue a title rather than start one. */
const CONNECTIVES = new Set(["of", "the", "a", "an", "in", "and", "or", "to", "for"]);

const MEDIA_ALIASES: Record<string, MediaType> = {
  ...WEAK_COMMAND_ALIASES,
  ...STRONG_COMMAND_ALIASES,
};

const REGION_ALIASES: Record<string, Region> = {
  bollywood: "india",
  indian: "india",
  hindi: "india",
  tamil: "india",
  telugu: "india",
  malayalam: "india",
  kannada: "india",
  bengali: "india",
  punjabi: "india",
  kdrama: "korea",
  korean: "korea",
  jdrama: "japan",
  japanese: "japan",
  cdrama: "china",
  chinese: "china",
  hollywood: "usa",
};

const LANGUAGE_ALIASES = new Set([
  "english",
  "hindi",
  "tamil",
  "telugu",
  "malayalam",
  "kannada",
  "bengali",
  "punjabi",
  "japanese",
  "korean",
  "chinese",
]);

export function inferSearchIntent(
  rawQuery: string,
  hints: { mediaType?: MediaType; region?: Region; language?: string } = {},
): SearchIntent {
  const terms = rawQuery.trim().split(/\s+/).filter(Boolean);
  let mediaType = hints.mediaType;
  let region = hints.region;
  let language = hints.language;
  if (!region && language) {
    region = languageRegion(language);
  }
  const queryTerms: string[] = [];

  for (const [index, term] of terms.entries()) {
    const normalized = term.toLowerCase();
    const mediaAlias = MEDIA_ALIASES[normalized];
    const regionAlias = REGION_ALIASES[normalized];
    // A media word only counts as a command when it *leads* the query and is
    // not the start of a title. "anime frieren" is a command; "Squid Game"
    // and "Game of Thrones" are titles — stripping every match once turned
    // them into "squid" and "of thrones".
    const next = terms[index + 1]?.toLowerCase();
    const followedByTitle = next !== undefined && !CONNECTIVES.has(next);
    const isStrong = STRONG_COMMAND_ALIASES[normalized] !== undefined;
    const isWeak = WEAK_COMMAND_ALIASES[normalized] !== undefined;
    // Strong words are never part of a film title, so they always strip when
    // leading ("tv the office"). Weak words are ordinary English and only
    // count when a real title word follows ("movie dune", not "game of …").
    const mediaWordIsCommand =
      index === 0 && terms.length > 1 && (isStrong || (isWeak && followedByTitle));
    const consumesMediaHint = Boolean(mediaAlias && !mediaType && mediaWordIsCommand);
    // Language and region words are qualifiers wherever they appear
    // ("dune hindi" means the Hindi release of Dune).
    const consumesRegionHint = Boolean(regionAlias && !region);
    if (consumesMediaHint) mediaType = mediaAlias;
    if (consumesRegionHint) region = regionAlias;
    const consumesLanguageHint = Boolean(!language && LANGUAGE_ALIASES.has(normalized));
    if (consumesLanguageHint) language = normalized;

    if (!consumesMediaHint && !consumesRegionHint && !consumesLanguageHint) {
      queryTerms.push(term);
    }
  }

  if (mediaType === "anime") region ??= "japan";
  if (rawQuery.toLowerCase().includes("kdrama")) mediaType ??= "tv";
  if (rawQuery.toLowerCase().includes("bollywood")) mediaType ??= "movie";

  const preferredSources: string[] = [];
  if (mediaType === "anime" || region === "japan" || region === "korea") preferredSources.push("nyaa");
  if (mediaType === "movie") preferredSources.push("yts");
  if (mediaType === "tv") preferredSources.push("eztv");
  if (mediaType === "game") preferredSources.push("fitgirl");
  if (region === "india") preferredSources.push("torrentgalaxy", "piratebay", "bitsearch");

  return {
    query: queryTerms.join(" ").trim() || rawQuery.trim(),
    // Kept verbatim: the catalogue resolves titles, and "Squid Game" must be
    // looked up as typed, not as the stripped source query.
    rawQuery: rawQuery.trim(),
    preferredSources,
    terms,
    ...(mediaType ? { mediaType } : {}),
    ...(region ? { region } : {}),
    ...(language ? { language } : {}),
  };
}

/**
 * Generate alternate query forms for when initial results are sparse.
 * Strips quality/codec tags, expands abbreviations, and simplifies the query
 * to maximize the chance of finding matching torrents.
 */
export function expandQuery(intent: SearchIntent): string[] {
  const alternatives: string[] = [];
  const base = intent.query;

  // Strategy 1: Strip quality/codec tags (most common cause of zero results)
  const stripped = base
    .replace(/\b(2160p|1080p|1080i|720p|480p|4k|uhd|hdr)\b/gi, "")
    .replace(/\b(x265|h265|hevc|x264|h264|av1|aac|dts|ddp?\d?(?:\.\d)?)\b/gi, "")
    .replace(/\b(bluray|web-?dl|webrip|brrip|hdcam|hdrip)\b/gi, "")
    .replace(/\b(proper|repack|internal|extended|directors?\s*cut)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped && stripped !== base && stripped.length >= 3) {
    alternatives.push(stripped);
  }

  // Strategy 2: Remove season/episode info for broader matching
  const noEpisode = stripped
    .replace(/\bs\d{1,2}e\d{1,3}\b/gi, "")
    .replace(/\bseason\s+\d+\b/gi, "")
    .replace(/\bepisode\s+\d+\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (noEpisode && noEpisode !== stripped && noEpisode.length >= 3) {
    alternatives.push(noEpisode);
  }

  // Strategy 3: Remove year for very specific queries
  const noYear = base.replace(/\b(19|20)\d{2}\b/g, "").replace(/\s+/g, " ").trim();
  if (noYear && noYear !== base && noYear.length >= 3) {
    alternatives.push(noYear);
  }

  // Strategy 4: Remove language tags for broader matching
  if (intent.language) {
    const noLang = base
      .replace(new RegExp(`\\b${escapeRegExp(intent.language)}\\b`, "gi"), "")
      .replace(/\b(dual\s*audio|multi\s*audio)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (noLang && noLang !== base && noLang.length >= 3) {
      alternatives.push(noLang);
    }
  }

  return [...new Set(alternatives)].slice(0, 3);
}

function languageRegion(language: string): Region | undefined {
  const normalized = language.toLowerCase();
  if (["hindi", "tamil", "telugu", "malayalam", "kannada", "bengali", "punjabi"].includes(normalized)) {
    return "india";
  }
  if (normalized === "japanese") return "japan";
  if (normalized === "korean") return "korea";
  if (normalized === "chinese") return "china";
  if (normalized === "english") return "global";
  return undefined;
}

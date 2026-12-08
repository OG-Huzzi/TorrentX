/**
 * What a TV release actually contains: one episode, a range of episodes, a
 * whole season, or the whole series.
 *
 * Without this the guided flow treats "The Last of Us S01E05 1080p" as a
 * perfectly good copy of "The Last of Us", so picking GOOD downloaded a single
 * episode. Knowing the scope lets the picker offer season packs first and
 * label everything honestly.
 */
export interface EpisodeInfo {
  season?: number;
  episode?: number;
  /** Last episode of a range, when one release covers several. */
  episodeEnd?: number;
  /** True when the release covers a whole season or the whole series. */
  pack: boolean;
  /** Short human label: "S01E05", "S01", "S01-S03", "Complete". */
  label: string;
}

const EPISODE_RANGE = /\bS(\d{1,2})[ ._-]?E(\d{1,3})(?:[ ._-]?-?[ ._-]?E?(\d{1,3}))?\b/i;
const SEASON_RANGE = /\bS(\d{1,2})[ ._-]?(?:-|to)[ ._-]?S(\d{1,2})\b/i;
const SEASON_SINGLE = /\bS(\d{1,2})\b/i;
const SEASON_WORD = /\bseason[ ._-]?(\d{1,2})\b/i;
const SEASON_WORD_RANGE = /\bseasons?[ ._-]?(\d{1,2})[ ._-]?(?:-|to)[ ._-]?(\d{1,2})\b/i;
const X_FORMAT = /\b(\d{1,2})x(\d{1,3})\b/i;
const COMPLETE_SERIES = /\b(?:complete[ ._-]?(?:series|collection)|all[ ._-]?seasons|the[ ._-]?complete[ ._-]?series)\b/i;
const COMPLETE_SEASON = /\b(?:complete[ ._-]?(?:season|first[ ._-]?season)|season[ ._-]?\d+[ ._-]?complete)\b/i;

/**
 * Read the scope out of a release title. Everything is best-effort: a title
 * that says nothing about seasons is treated as a plain (film-length) release.
 */
export function parseEpisode(title: string): EpisodeInfo {
  const text = title.replace(/[._]/g, " ").replace(/\s+/g, " ");

  // Complete-series wording beats everything else.
  if (COMPLETE_SERIES.test(text)) {
    return { pack: true, label: "Complete" };
  }

  const range = text.match(SEASON_RANGE);
  if (range) {
    const from = Number(range[1]);
    const to = Number(range[2]);
    return { season: from, pack: true, label: `S${pad(from)}-S${pad(to)}` };
  }

  const wordRange = text.match(SEASON_WORD_RANGE);
  if (wordRange) {
    const from = Number(wordRange[1]);
    const to = Number(wordRange[2]);
    return { season: from, pack: true, label: `S${pad(from)}-S${pad(to)}` };
  }

  const episode = text.match(EPISODE_RANGE);
  if (episode) {
    const season = Number(episode[1]);
    const first = Number(episode[2]);
    const last = episode[3] ? Number(episode[3]) : undefined;
    // "S01E01-E08" is a season pack wearing an episode's clothes.
    const spansSeason = last !== undefined && last - first >= 5;
    return {
      season,
      episode: first,
      ...(last !== undefined ? { episodeEnd: last } : {}),
      pack: spansSeason,
      label:
        last !== undefined && last !== first
          ? `S${pad(season)}E${pad(first)}-E${pad(last)}`
          : `S${pad(season)}E${pad(first)}`,
    };
  }

  const xFormat = text.match(X_FORMAT);
  if (xFormat) {
    const season = Number(xFormat[1]);
    const number = Number(xFormat[2]);
    return { season, episode: number, pack: false, label: `S${pad(season)}E${pad(number)}` };
  }

  if (COMPLETE_SEASON.test(text)) {
    const season = Number(text.match(SEASON_WORD)?.[1] ?? text.match(SEASON_SINGLE)?.[1] ?? 0);
    return { ...(season ? { season } : {}), pack: true, label: season ? `S${pad(season)}` : "Complete season" };
  }

  const seasonWord = text.match(SEASON_WORD);
  if (seasonWord) {
    const season = Number(seasonWord[1]);
    return { season, pack: true, label: `S${pad(season)}` };
  }

  const seasonSingle = text.match(SEASON_SINGLE);
  if (seasonSingle) {
    const season = Number(seasonSingle[1]);
    // A bare "S01" is a season pack; "S01E05" was already handled above.
    return { season, pack: true, label: `S${pad(season)}` };
  }

  return { pack: false, label: "" };
}

/** True when the title looks like an episode or a season rather than a film. */
export function looksLikeSeries(title: string): boolean {
  const info = parseEpisode(title);
  return info.pack || info.episode !== undefined;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * A small, deliberately conservative content policy.
 *
 * TorrentX is meant to be usable by anyone in a household — "so easy a kid can
 * do it" only holds if a search for a family film cannot return pornography.
 * The check is applied to result titles, which is where these releases
 * advertise themselves.
 *
 * It is a denylist of explicit markers, not a classifier: it errs towards
 * letting ambiguous titles through rather than blocking a real film.
 */
const ADULT_PATTERNS: readonly RegExp[] = [
  /\bxxx\b/,
  /\bporn(?:o|ography)?\b/,
  /\bhentai\b/,
  /\bnsfw\b/,
  /\bonlyfans\b/,
  /\b(?:brazzers|reality\s*kings|bang\s*bros|mofos|digital\s*playground|naughty\s*america)\b/,
  /\b(?:blacked|tushy|vixen|legalporno|passion\s*hd|x\s*art|x-art)\b/,
  /\b(?:milf|creampie|gangbang|threesome|orgy|squirt(?:ing)?)\b/,
  /\b(?:stepmom|stepsister|stepsis|stepbro)\b/,
  /\bpornhub\b|\bxvideos\b|\bxnxx\b/,
  // "adult" is allowed when it is the Adult Swim television brand.
  /\badult\b(?!\s*swim)/,
];

/** True when a release title advertises explicit adult content. */
export function isAdultTitle(title: string): boolean {
  const lower = title.toLowerCase();
  return ADULT_PATTERNS.some((pattern) => pattern.test(lower));
}

/**
 * Titles that are not what they claim: fake "downloaders", survey scams and
 * executable payloads disguised as video releases.
 */
const DECEPTIVE_PATTERNS: readonly RegExp[] = [
  /\b(?:free\s*v-?bucks|free\s*robux|paypal\s+generator|gift\s*card\s*generator)\b/,
  /\b(?:survey|verify\s*your\s*account)\b.*\b(?:download|watch)\b/,
];

/** An executable file name. */
const EXECUTABLE = /\.(?:exe|scr|bat|cmd|vbs|ps1|jar)\b/;
/**
 * ...which is completely normal for a game or application release. Only an
 * executable that appears where a *video* should be is suspicious.
 */
const SOFTWARE_RELEASE_HINT =
  /\b(?:repack|setup|installer|fitgirl|dodi|elamigos|portable|codex|plaza|skidrow|rune|crackfix|update|patch|iso)\b/;

export function isDeceptiveTitle(title: string): boolean {
  const lower = title.toLowerCase();
  if (DECEPTIVE_PATTERNS.some((pattern) => pattern.test(lower))) return true;
  return EXECUTABLE.test(lower) && !SOFTWARE_RELEASE_HINT.test(lower);
}

/** The single gate the search engine applies to every candidate result. */
export function isBlockedTitle(
  title: string,
  options: { blockAdult?: boolean | undefined } = {},
): boolean {
  if (options.blockAdult !== false && isAdultTitle(title)) return true;
  return isDeceptiveTitle(title);
}

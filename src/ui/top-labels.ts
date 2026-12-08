import type { TopPeriod } from "../types/search.js";

/**
 * Human labels for the browse modes, kept in one place so the header, the
 * notice and the help screen can never disagree.
 */
export const TOP_LABEL: Record<TopPeriod, string> = {
  popular: "Popular",
  week: "This week",
  today: "New today",
};

/** One-line description shown when the mode changes. */
export const TOP_DESCRIPTION: Record<TopPeriod, string> = {
  popular: "the all-time best",
  week: "released in the last 7 days",
  today: "released in the last 24 hours",
};

/** Cycle order for the `t` key: most useful first. */
const ORDER: readonly TopPeriod[] = ["popular", "week", "today"];

export function nextTopPeriod(current: TopPeriod | null): TopPeriod {
  if (current === null) return "popular";
  const index = ORDER.indexOf(current);
  return ORDER[(index + 1) % ORDER.length] ?? "popular";
}

/** The header for the results panel in browse mode. */
export function topHeading(period: TopPeriod, count: number): string {
  return `${TOP_LABEL[period]}${count ? ` (${count})` : ""}`;
}

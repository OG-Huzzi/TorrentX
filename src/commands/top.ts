import type { SearchEngine } from "../core/search-engine.js";
import { ResultStore } from "../services/result-store.js";
import type { TopPeriod } from "../types/search.js";
import { renderReport } from "../ui/render.js";
import { toSearchOptions, type CliSearchOptions } from "./search.js";

const PERIODS: readonly TopPeriod[] = ["popular", "week", "today"];

/**
 * Period names a person would actually type. "best"/"all" are accepted as
 * aliases for the all-time list because that is what the screen shows.
 */
const ALIASES: Record<string, TopPeriod> = {
  popular: "popular",
  best: "popular",
  all: "popular",
  alltime: "popular",
  "all-time": "popular",
  week: "week",
  weekly: "week",
  "7d": "week",
  today: "today",
  new: "today",
  "24h": "today",
};

export function parseTopPeriod(raw: string | undefined): TopPeriod {
  // Opening the browse screen with no argument shows the all-time best: it is
  // the most useful thing to land on and it does not change every hour.
  if (!raw) return "popular";
  const normalized = raw.toLowerCase();
  const resolved = ALIASES[normalized];
  if (resolved) return resolved;
  throw new Error(
    `Period must be one of: ${PERIODS.join(", ")} (aliases: best, new, 24h, 7d).`,
  );
}

export async function executeTop(
  engine: SearchEngine,
  rawPeriod: string | undefined,
  cliOptions: CliSearchOptions,
): Promise<void> {
  const period = parseTopPeriod(rawPeriod);
  const searchOptions = toSearchOptions({
    ...cliOptions,
    limit: cliOptions.limit ?? "100",
  });

  const report = await engine.search("", {
    ...searchOptions,
    top: period,
    expandQuery: false,
  });
  await new ResultStore().save(report.results).catch(() => undefined);

  if (cliOptions.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  renderReport(report, cliOptions.mobile === undefined ? {} : { mobile: cliOptions.mobile });
  if (report.results.length) {
    console.log("\nUse `torrentx magnet 2`, `torrentx open 2`, or `torrentx export 2`.");
  }
}

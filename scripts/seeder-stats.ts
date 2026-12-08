/** Distribution of seeder counts in the final result list. */
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { createDefaultSources } from "../src/sources/index.js";

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);

for (const query of process.argv.slice(2)) {
  const report = await engine.search(query, { limit: 100, enrich: false, cache: false });
  const buckets = { zero: 0, low: 0, mid: 0, high: 0, unknown: 0 };
  for (const result of report.results) {
    if (result.seedersUnknown) buckets.unknown += 1;
    else if (result.seeders === 0) buckets.zero += 1;
    else if (result.seeders < 5) buckets.low += 1;
    else if (result.seeders < 50) buckets.mid += 1;
    else buckets.high += 1;
  }
  console.log(
    `${query.padEnd(22)} total=${String(report.results.length).padStart(3)}  ` +
      `0-seed=${String(buckets.zero).padStart(2)}  <5=${String(buckets.low).padStart(2)}  ` +
      `5-50=${String(buckets.mid).padStart(2)}  50+=${String(buckets.high).padStart(3)}  ` +
      `unknown=${buckets.unknown}`,
  );
}

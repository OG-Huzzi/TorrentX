/**
 * Live end-to-end probe: runs the real SearchEngine against the network and
 * reports per-source health, result counts and latency for a set of queries.
 *
 * Usage: node node_modules/tsx/dist/cli.mjs scripts/live-check.ts "dune" "the matrix"
 */
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { createDefaultSources } from "../src/sources/index.js";

const queries = process.argv.slice(2);
if (queries.length === 0) queries.push("dune", "the matrix", "3 idiots", "interstellar", "the office");

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);

const totals = new Map<string, { ok: number; fail: number; results: number; ms: number[]; errors: Set<string> }>();

for (const query of queries) {
  const started = Date.now();
  const report = await engine.search(query, { limit: 60, enrich: false, cache: false });
  const elapsed = Date.now() - started;

  const withMagnet = report.results.filter((r) => r.magnetUri).length;
  console.log(
    `\n### ${query}  →  ${report.results.length} results (${withMagnet} with magnet) in ${elapsed} ms`,
  );
  console.log(
    `    canonical: ${report.intent.canonicalTitle ?? "none"} (${report.intent.canonicalType ?? "-"}) ${report.intent.canonicalImdbId ?? ""}`,
  );
  console.log(
    `    top: ${report.results
      .slice(0, 3)
      .map((r) => `${r.title.slice(0, 46)} [${r.seeders}s ${r.quality ?? "?"}]`)
      .join(" | ")}`,
  );

  for (const run of report.sources) {
    const entry =
      totals.get(run.source) ??
      { ok: 0, fail: 0, results: 0, ms: [] as number[], errors: new Set<string>() };
    if (run.error) {
      entry.fail += 1;
      entry.errors.add(run.error.slice(0, 40));
    } else {
      entry.ok += 1;
    }
    entry.results += run.resultCount;
    entry.ms.push(run.durationMs);
    totals.set(run.source, entry);
  }
}

console.log("\n=== SOURCE HEALTH ACROSS QUERIES ===");
const rows = [...totals.entries()].sort((a, b) => b[1].results - a[1].results);
for (const [id, s] of rows) {
  const avg = Math.round(s.ms.reduce((a, b) => a + b, 0) / Math.max(1, s.ms.length));
  const status = s.fail === 0 ? "OK  " : `${s.fail} FAIL`;
  const err = s.errors.size ? `  ${[...s.errors].join("; ")}` : "";
  console.log(
    `${id.padEnd(14)} ${status.padEnd(8)} results=${String(s.results).padStart(5)}  avg=${String(avg).padStart(5)}ms${err}`,
  );
}

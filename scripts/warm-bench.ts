/**
 * Measures first-search latency with and without connection pre-warming.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/warm-bench.ts [query] [waitMs]
 */
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { HttpClient } from "../src/services/http-client.js";
import { preconnectSources, shouldPreconnect } from "../src/services/preconnect.js";
import { createDefaultSources } from "../src/sources/index.js";

const query = process.argv[2] ?? "inception";
const waitMs = Number(process.argv[3] ?? 2500);
const config = createConfig({ cacheTtlMs: 0 });

async function timedSearch(label: string, engine: SearchEngine): Promise<void> {
  const started = Date.now();
  const report = await engine.search(query, { limit: 40, enrich: false, cache: false });
  console.log(
    `${label.padEnd(22)} ${String(Date.now() - started).padStart(5)} ms   ` +
      `${report.results.length} results`,
  );
}

// --- cold: no warm-up at all ------------------------------------------------
{
  const engine = new SearchEngine(createDefaultSources(config), config);
  await timedSearch("cold (no warm-up)", engine);
}

// --- warm: pre-connect, then wait like a person typing ----------------------
{
  const http = new HttpClient(config);
  const warmStarted = Date.now();
  if (shouldPreconnect(config)) void preconnectSources(http).catch(() => undefined);
  console.log(`\npre-connecting, waiting ${waitMs} ms like someone typing…`);
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  console.log(`preconnect settled in ${Date.now() - warmStarted} ms\n`);

  const engine = new SearchEngine(createDefaultSources(config), config);
  await timedSearch("warm (pre-connected)", engine);
  await timedSearch("warm (repeat)", engine);
}

/**
 * Renders the real TUI's browse screen against the live network.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/browse-shot.tsx [category]
 */
import { render } from "ink-testing-library";
import { createElement } from "react";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { createDefaultSources } from "../src/sources/index.js";
import { TorrentXApp } from "../src/ui/app.js";

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);

const app = render(
  createElement(TorrentXApp, { engine, options: { cache: false, enrich: false } }),
  { columns: 100, rows: 30 } as never,
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function shot(label: string): Promise<void> {
  await sleep(150);
  console.log(`\n================ ${label} ================`);
  console.log(app.lastFrame() ?? "");
}

await sleep(300);
await shot("SPLASH (no search fired yet)");

// Enter on an empty box = browse the category's best.
app.stdin.write("\r");
await sleep(5000);
await shot("BROWSE — Popular");

// Cycle to the next browse mode.
app.stdin.write("t");
await sleep(4000);
await shot("BROWSE — This week");

app.unmount();
process.exit(0);

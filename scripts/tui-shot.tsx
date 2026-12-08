/**
 * Renders the real TUI against the live network and prints each screen as
 * plain text, so the guided flow can be inspected without a terminal.
 *
 * Usage: node node_modules/tsx/dist/cli.mjs scripts/tui-shot.tsx "dune"
 */
import { render } from "ink-testing-library";
import { createElement } from "react";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { createDefaultSources } from "../src/sources/index.js";
import { TorrentXApp } from "../src/ui/app.js";

const query = process.argv[2] ?? "dune";

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);

const app = render(
  createElement(TorrentXApp, {
    engine,
    options: { cache: false, enrich: false },
  }),
  { columns: 100, rows: 30 } as never,
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function settle(ms: number): Promise<void> {
  await sleep(ms);
}

function shot(label: string): void {
  const frame = app.lastFrame() ?? "";
  console.log(`\n\n================ ${label} ================`);
  console.log(frame);
}

shot("SPLASH");
await settle(300);

// Type the query and submit. Each keystroke gets its own render tick, like a
// person typing; a single burst is a paste and is covered by the unit tests.
for (const char of query) {
  app.stdin.write(char);
  await sleep(30);
}
await sleep(120);
app.stdin.write("\r");

await settle(2500);
shot(`TITLE PICKER — "${query}"`);

// Open the first title.
app.stdin.write("\r");
await settle(6000);
shot("RELEASE PICKER — three choices");

// Move down twice to show the SMALL tier highlighted.
app.stdin.write("\u001b[B");
app.stdin.write("\u001b[B");
await settle(300);
shot("RELEASE PICKER — SMALL selected");

app.unmount();
process.exit(0);

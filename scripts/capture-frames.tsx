/**
 * Dumps clean TUI frames to text files so the marketing visuals are built from
 * real app output rather than invented mock-ups.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/capture-frames.tsx
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { render } from "ink-testing-library";
import { createElement } from "react";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { createDefaultSources } from "../src/sources/index.js";
import { TorrentXApp } from "../src/ui/app.js";

const OUT = "assets/frames";
await mkdir(OUT, { recursive: true });

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

Object.defineProperty(process.stdout, "columns", { value: 100, configurable: true });
Object.defineProperty(process.stdout, "rows", { value: 30, configurable: true });

const app = render(
  createElement(TorrentXApp, { engine, options: { cache: false, enrich: false } }),
);

async function save(name: string): Promise<void> {
  const frame = app.lastFrame() ?? "";
  await writeFile(join(OUT, `${name}.txt`), frame, "utf8");
  console.log(`saved ${name} (${frame.split("\n").length} lines)`);
}

await sleep(300);
await save("01-splash");

for (const char of "dune") {
  app.stdin.write(char);
  await sleep(30);
}
app.stdin.write("\r");
await sleep(3000);
await save("02-titles");

app.stdin.write("\r");
await sleep(5000);
await save("03-releases");

// Highlight GOOD, the choice most people want.
app.stdin.write("\u001b[B");
await sleep(250);
await save("04-good");

// Browse view: Enter on an empty box.
app.stdin.write("\u001b"); // back to titles
await sleep(300);
app.stdin.write("\u001b"); // back to splash
await sleep(300);
app.stdin.write("\r"); // empty search = browse
await sleep(4000);
await save("05-browse");

app.unmount();
process.exit(0);

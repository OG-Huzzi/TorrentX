/**
 * Renders the downloads panel, which is otherwise only reachable by pressing
 * `w` in a live session. Catches runtime errors in the panel.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/downloads-shot.tsx
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "ink-testing-library";
import { createElement } from "react";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { DownloadManager } from "../src/services/download-manager.js";
import { createDefaultSources } from "../src/sources/index.js";
import { TorrentXApp } from "../src/ui/app.js";

const directory = await mkdtemp(join(tmpdir(), "torrentx-dlshot-"));
process.env.TORRENTX_STATE_DIR = directory;
process.env.TORRENTX_DOWNLOAD_DIR = join(directory, "dl");

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);
const manager = new DownloadManager(join(directory, "dl"));
await manager.restore().catch(() => undefined);

const app = render(
  createElement(TorrentXApp, {
    engine,
    options: { cache: false, enrich: false },
    downloadManager: manager,
  }),
  { columns: 100, rows: 30 } as never,
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

await sleep(400);
console.log("\n================ OPENING SCREEN ================");
console.log(app.lastFrame() ?? "");

// `w` toggles the downloads panel from any non-splash screen.
app.stdin.write("w");
await sleep(400);
console.log("\n================ DOWNLOADS (empty) ================");
console.log(app.lastFrame() ?? "");

// Press every key the panel handles; none may throw.
for (const key of ["\u001b[A", "\u001b[B", "p", "x", "t", "s", "o", "\r"]) {
  app.stdin.write(key);
  await sleep(120);
}
console.log("\n================ DOWNLOADS (after every key) ================");
console.log(app.lastFrame() ?? "");

// Help must fit on one screen and stay readable.
app.stdin.write("\u001b");
await sleep(150);
app.stdin.write("?");
await sleep(250);
console.log("\n================ HELP ================");
console.log(app.lastFrame() ?? "");

app.unmount();
await manager.destroy().catch(() => undefined);
await rm(directory, { recursive: true, force: true }).catch(() => undefined);
process.exit(0);

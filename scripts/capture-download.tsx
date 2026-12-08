/**
 * Captures a real, in-progress download in the downloads panel — actual
 * progress, actual speed, actual peer count. Nothing here is mocked.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/capture-download.tsx
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "ink-testing-library";
import { createElement } from "react";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { DownloadManager } from "../src/services/download-manager.js";
import { createDefaultSources } from "../src/sources/index.js";
import { TorrentXApp } from "../src/ui/app.js";

const OUT = "assets/frames";
await mkdir(OUT, { recursive: true });

const work = await mkdtemp(join(tmpdir(), "torrentx-shot-"));
process.env.TORRENTX_STATE_DIR = work;
process.env.TORRENTX_DOWNLOAD_DIR = join(work, "dl");

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);

console.log("searching for a healthy copy…");
const report = await engine.search("dune", { limit: 25, enrich: false, cache: false, mediaType: "movie" });
const pick = report.results
  .filter((result) => result.magnetUri && result.seeders > 100)
  .filter((result) => (result.sizeBytes ?? 0) > 3e8 && (result.sizeBytes ?? 0) < 3.0e9)
  .filter((result) => /dune/i.test(result.title) && !/prophecy|s\d{2}e\d{2}/i.test(result.title))
  .sort((a, b) => b.seeders - a.seeders)[0];

if (!pick) {
  console.log("no suitable release found");
  process.exit(1);
}
console.log(
  `downloading: ${pick.title} (${pick.seeders} seeds, ${((pick.sizeBytes ?? 0) / 1e9).toFixed(2)} GB)`,
);

const manager = new DownloadManager(join(work, "dl"));
await manager.startDownload(pick);

Object.defineProperty(process.stdout, "columns", { value: 100, configurable: true });
Object.defineProperty(process.stdout, "rows", { value: 30, configurable: true });

const app = render(
  createElement(TorrentXApp, {
    engine,
    options: { cache: false, enrich: false },
    downloadManager: manager,
  }),
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// The app opens straight on the downloads panel when a transfer is active,
// so no key press is needed here.
await sleep(1200);

// Capture while the transfer is meaningfully under way, so the progress bar in
// the marketing shot reflects real progress rather than 1 %.
const deadline = Date.now() + 280_000;
let saved = 0;
while (Date.now() < deadline && saved < 3) {
  await sleep(5000);
  const item = manager.getDownloads()[0];
  const progress = item?.liveProgress;
  const fraction = progress && progress.total > 0 ? progress.downloaded / progress.total : 0;
  const finished = item?.status === "completed" || item?.status === "seeding";

  if (fraction >= 0.25 || finished) {
    saved += 1;
    await writeFile(join(OUT, `06-download-${saved}.txt`), app.lastFrame() ?? "", "utf8");
    console.log(
      `frame ${saved}: ${(fraction * 100).toFixed(0)}% ` +
        `(${((progress?.downloaded ?? 0) / 1048576).toFixed(0)} MiB), ` +
        `${((progress?.downloadSpeed ?? 0) / 1048576).toFixed(2)} MiB/s, ${progress?.peers ?? 0} peers`,
    );
    if (finished) break;
    if (saved >= 3) break;
  }
}

app.unmount();
await manager.destroy().catch(() => undefined);
await rm(work, { recursive: true, force: true }).catch(() => undefined);
process.exit(0);

/**
 * End-to-end proof of the whole chain: search → pick → download → bytes.
 *
 * Takes the top results of a live search and starts a real download through
 * DownloadManager, then reports whether metadata, peers and actual bytes
 * arrived. This is the check that answers "do the download options work?".
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/e2e-check.ts "the matrix" [seconds]
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { DownloadManager } from "../src/services/download-manager.js";
import { createDefaultSources } from "../src/sources/index.js";

const query = process.argv[2] ?? "the matrix";
const seconds = Number(process.argv[3] ?? 60);

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);
const directory = await mkdtemp(join(tmpdir(), "torrentx-e2e-"));

console.log(`query      : ${query}`);
console.log(`directory  : ${directory}`);

const report = await engine.search(query, { limit: 20, enrich: false, cache: false });
console.log(
  `resolved   : ${report.intent.canonicalTitle ?? "none"} ${report.intent.canonicalImdbId ?? ""}`,
);
console.log(`results    : ${report.results.length}\n`);

// Take the top few downloadable results, healthiest first.
const candidates = report.results
  .filter((result) => result.magnetUri && result.seeders > 0)
  .sort((a, b) => b.seeders - a.seeders)
  .slice(0, 3);

if (candidates.length === 0) {
  console.log("FAIL: no downloadable result");
  await rm(directory, { recursive: true, force: true });
  process.exit(1);
}

const manager = new DownloadManager(directory);
let best = { downloaded: 0, peers: 0, title: "", source: "", seeders: 0 };

// Report a dead copy being swapped for a working one.
manager.on("fallback", (_dead, replacement, reason) => {
  console.log(`\nfallback   : ${reason} -> ${replacement.title.slice(0, 50)}`);
});

try {
  for (const candidate of candidates) {
    console.log(
      `trying     : ${candidate.title.slice(0, 58)}\n` +
        `             ${candidate.seeders} seeds · ${candidate.source}`,
    );
    // Hand the manager the other candidates, exactly as the UI does, so a dead
    // torrent is replaced automatically instead of stalling.
    const alternatives = candidates.filter((entry) => entry.id !== candidate.id);
    const item = await manager.startDownload(candidate, alternatives);
    const startedAt = Date.now();
    let last = 0;
    let activeId = item.id;

    while (Date.now() - startedAt < seconds * 1000) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      // A fallback swaps in a new download; follow it.
      const downloads = manager.getDownloads();
      const current =
        downloads.find((entry) => entry.id === activeId) ??
        downloads.find((entry) => entry.status === "downloading");
      if (current) activeId = current.id;
      const progress = current?.liveProgress;
      const downloaded = progress?.downloaded ?? 0;
      const peers = progress?.peers ?? 0;
      if (downloaded > last) {
        last = downloaded;
        process.stdout.write(
          `\r             ${(downloaded / 1_048_576).toFixed(1)} MiB  ` +
            `${(progress?.downloadSpeed ?? 0) / 1024 | 0} KiB/s  ${peers} peers   `,
        );
      }
      if (downloaded > best.downloaded) {
        best = {
          downloaded,
          peers,
          title: current?.title ?? candidate.title,
          source: candidate.source,
          seeders: candidate.seeders,
        };
      }
      // Enough to prove the chain works without downloading a whole film.
      if (downloaded > 24 * 1_048_576) break;
    }
    console.log("");

    if (best.downloaded > 8 * 1_048_576) break;
    console.log(`             not enough data, trying the next result\n`);
    await manager.cancelDownload(item.id).catch(() => undefined);
  }
} finally {
  await manager.destroy().catch(() => undefined);
  await rm(directory, { recursive: true, force: true }).catch(() => undefined);
}

const mib = best.downloaded / 1_048_576;
if (best.downloaded <= 0) {
  console.log("\n--- verdict ---\nFAIL: no bytes were downloaded from any result");
  process.exit(1);
}
console.log("\n--- verdict ---");
console.log(
  `PASS: ${mib.toFixed(1)} MiB downloaded from "${best.title.slice(0, 50)}" ` +
    `(${best.source}, ${best.seeders} seeds, ${best.peers} peers connected)`,
);
process.exit(0);

/**
 * postinstall script that applies runtime safety patches to webtorrent.
 *
 * Re-run after every `npm install` (wired up via `postinstall`). If lifecycle
 * scripts are skipped (e.g. `npx` or `--ignore-scripts`), DownloadEngine also
 * applies the same patches automatically at runtime before importing webtorrent.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { applyWebtorrentPatches } from "./webtorrent-patches.mjs";

/**
 * Locate webtorrent the way Node does, not relative to this script: in a
 * consumer install (`npx torrentx`, `npm i -g torrentx`) npm hoists it to the
 * top-level node_modules, beside torrentx rather than inside it.
 */
function resolvePatchDirs() {
  const webtorrentEntry = createRequire(import.meta.url).resolve("webtorrent");
  const webtorrentRequire = createRequire(webtorrentEntry);
  const libDir = pathToFileURL(`${join(dirname(webtorrentEntry), "lib")}/`);
  let trackerClientDir;
  try {
    const trackerEntry = webtorrentRequire.resolve("bittorrent-tracker");
    trackerClientDir = pathToFileURL(`${join(dirname(trackerEntry), "lib", "client")}/`);
  } catch {
    trackerClientDir = undefined;
  }
  let simplePeerDir;
  try {
    const peerEntry = webtorrentRequire.resolve("@thaunknown/simple-peer/lite.js");
    simplePeerDir = pathToFileURL(`${dirname(peerEntry)}/`);
  } catch {
    simplePeerDir = undefined;
  }
  return { libDir, trackerClientDir, simplePeerDir };
}

// Intentionally exit 0 even when patches cannot be applied: a broken npm
// install is worse than an unpatched dependency, and DownloadEngine self-heals
// or fails fast at runtime when the patches are missing.
try {
  const { libDir, trackerClientDir, simplePeerDir } = resolvePatchDirs();
  const results = await applyWebtorrentPatches(libDir, trackerClientDir, simplePeerDir);
  for (const { name, status } of results) {
    if (status === "already_patched") {
      console.log(`webtorrent: ${name} — already patched.`);
    } else if (status === "patched") {
      console.log(`webtorrent: ${name} — patched.`);
    } else {
      console.warn(
        `webtorrent: ${name} — expected code not found; the dependency ` +
          `probably changed version. Downloads will refuse to start until ` +
          `scripts/patch-webtorrent.mjs is updated for the new version.`,
      );
    }
  }
} catch (error) {
  console.warn(
    `webtorrent: could not apply patches (${error instanceof Error ? error.message : String(error)}). ` +
      "Downloads will refuse to start until `node scripts/patch-webtorrent.mjs` succeeds.",
  );
}

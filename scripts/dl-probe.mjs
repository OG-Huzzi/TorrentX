/**
 * Quick torrent probe used to pick a legal, well-seeded test torrent for
 * scripts/download-check.ts.
 *
 * For each argument (a .torrent URL, a local .torrent path, or a magnet URI) it
 * prints infoHash / name / total size / files / web seeds, then announces to
 * every HTTP + UDP tracker in the torrent (plus public fallbacks) through
 * bittorrent-tracker and reports how many seeders, leechers and peers the
 * trackers actually know about. That answers "does this torrent have a swarm I
 * can reach from this network?" without starting a download.
 *
 * Usage:
 *   node scripts/dl-probe.mjs <url|path|magnet> [more...]
 *   PROBE_TRACKERS=1 node scripts/dl-probe.mjs ...   # also probe public trackers
 */
import { readFile } from "node:fs/promises";
import parseTorrent from "parse-torrent";
import Client from "bittorrent-tracker/client";

const PUBLIC_TRACKERS = [
  "http://tracker.opentrackr.org:1337/announce",
  "https://tracker.tamersunion.org:443/announce",
  "http://tracker.openbittorrent.com:80/announce",
  "http://tracker.files.fm:6969/announce",
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://tracker.tiny-vps.com:6969/announce",
  "udp://explodie.org:6969/announce",
  "udp://tracker.dler.org:6969/announce",
];

const ANNOUNCE_MS = Number(process.env.PROBE_ANNOUNCE_MS ?? 12000);

function isHttp(u) {
  return typeof u === "string" && /^https?:/i.test(u);
}

async function load(input) {
  if (isHttp(input)) {
    const res = await fetch(input, { redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseTorrent(Buffer.from(await res.arrayBuffer()));
  }
  if (/^magnet:/i.test(input)) return parseTorrent(input);
  return parseTorrent(await readFile(input));
}

function fmt(n) {
  if (!Number.isFinite(n)) return "?";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(2)} ${units[i]}`;
}

/** Announce to every tracker and collect per-tracker results. */
function announce(parsed, trackers) {
  return new Promise((resolve) => {
    const seen = new Map();
    const peers = new Set();
    let client;
    let finished = false;

    const finish = (reason) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        client?.destroy();
      } catch {
        /* ignore */
      }
      resolve({ reason, trackers: [...seen.values()], peerCount: peers.size });
    };

    const timer = setTimeout(() => finish("timeout"), ANNOUNCE_MS);
    try {
      client = new Client({
        infoHash: parsed.infoHash,
        announce: trackers,
        peerId: Buffer.from("-TX0001-000000000000"),
        port: 6881,
      });
    } catch (error) {
      resolve({ reason: `client error: ${error.message}`, trackers: [], peerCount: 0 });
      return;
    }

    client.on("error", (err) => {
      seen.set("client", { tracker: "client", error: err.message });
    });
    client.on("warning", (err) => {
      seen.set(`warn:${err.message}`, { tracker: "warning", error: err.message });
    });
    client.on("update", (data) => {
      seen.set(data.announce, {
        tracker: data.announce,
        seeders: data.complete,
        leechers: data.incomplete,
      });
      if (seen.size >= trackers.length) finish("all-trackers-reported");
    });
    client.on("peer", (peer) => {
      peers.add(`${peer.host}:${peer.port}`);
    });

    client.start();
  });
}

const onlyTrackers = process.argv.slice(2);
for (const input of onlyTrackers) {
  console.log(`\n=== ${input}`);
  let parsed;
  try {
    parsed = await load(input);
  } catch (error) {
    console.log(`  LOAD FAILED: ${error.message}`);
    continue;
  }
  console.log(`  name      : ${parsed.name}`);
  console.log(`  infoHash  : ${parsed.infoHash}`);
  console.log(`  length    : ${parsed.length} bytes (${fmt(parsed.length)})`);
  if (parsed.files?.length) {
    console.log(`  files     : ${parsed.files.length}`);
    for (const f of parsed.files.slice(0, 8)) {
      console.log(`    - ${f.name ?? f.path} (${fmt(f.length)})`);
    }
    if (parsed.files.length > 8) console.log(`    ... ${parsed.files.length - 8} more`);
  }
  if (parsed.urlList?.length) {
    console.log(`  web seeds : ${parsed.urlList.length}`);
    for (const u of parsed.urlList.slice(0, 3)) console.log(`    - ${u}`);
  }

  const own = (parsed.announce ?? []).filter((t) => /^(https?|udp|wss?):/i.test(t));
  const trackers = [...new Set([...own, ...PUBLIC_TRACKERS])];
  console.log(`  trackers  : ${trackers.length} (${own.length} from torrent)`);

  const result = await announce(parsed, trackers);
  console.log(`  announce  : stopped after ${result.reason}, peerCount=${result.peerCount}`);
  const rows = result.trackers.sort((a, b) => (b.seeders ?? -1) - (a.seeders ?? -1));
  for (const r of rows) {
    if (r.error) console.log(`    ${r.tracker} -> ${r.error}`);
    else
      console.log(
        `    ${r.tracker} -> seeders=${r.seeders ?? "?"} leechers=${r.leechers ?? "?"}`,
      );
  }
}
process.exit(0);

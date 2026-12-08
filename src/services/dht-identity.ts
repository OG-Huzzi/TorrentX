import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * A stable BitTorrent DHT node id, persisted between runs.
 *
 * webtorrent generates a random id on every process start, which means an
 * empty routing table and 30-60 s of unusable DHT at the beginning of every
 * session. TorrentX sessions are often shorter than that. A saved id also
 * makes this node a well-behaved DHT citizen: its buckets stay stable instead
 * of churning every launch.
 *
 * This is not an anonymity identifier — it identifies a peer on the DHT the
 * way any peer is identified, and nothing about the user is derived from it.
 */
const NODE_ID_PATTERN = /^[0-9a-f]{40}$/;

let cached: string | undefined;

export function dhtNodeIdPath(): string {
  const base = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
  return join(base, "torrentx", "dht-node-id");
}

export function loadOrCreateDhtNodeId(path = dhtNodeIdPath()): string {
  if (cached) return cached;

  try {
    const existing = readFileSync(path, "utf8").trim().toLowerCase();
    if (NODE_ID_PATTERN.test(existing)) {
      cached = existing;
      return existing;
    }
  } catch {
    // No identity yet (or an unreadable one): fall through and create it.
  }

  const created = randomBytes(20).toString("hex");
  cached = created;
  try {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, `${created}\n`, "utf8");
  } catch {
    // A read-only home is not fatal: the id simply stays process-local.
  }
  return created;
}

/** Test helper: forget the memoised id. */
export function resetDhtNodeIdCache(): void {
  cached = undefined;
}

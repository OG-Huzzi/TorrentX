import os from "node:os";
import path from "node:path";
import { mkdtemp, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  dhtNodeIdPath,
  loadOrCreateDhtNodeId,
  resetDhtNodeIdCache,
} from "../src/services/dht-identity.js";
import { PUBLIC_TRACKERS } from "../src/utils/trackers.js";

describe("dht identity", () => {
  it("creates a 40-character hex id and persists it", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-dht-"));
    const file = path.join(directory, "dht-node-id");
    resetDhtNodeIdCache();

    const created = loadOrCreateDhtNodeId(file);
    expect(created).toMatch(/^[0-9a-f]{40}$/);
    expect((await readFile(file, "utf8")).trim()).toBe(created);
  });

  it("reuses the persisted id on the next run", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-dht-"));
    const file = path.join(directory, "dht-node-id");
    resetDhtNodeIdCache();
    const first = loadOrCreateDhtNodeId(file);

    resetDhtNodeIdCache();
    expect(loadOrCreateDhtNodeId(file)).toBe(first);
  });

  it("replaces a corrupt id file", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-dht-"));
    const file = path.join(directory, "dht-node-id");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(file, "not-a-node-id", "utf8");
    resetDhtNodeIdCache();

    expect(loadOrCreateDhtNodeId(file)).toMatch(/^[0-9a-f]{40}$/);
  });

  it("lives next to the rest of the cache", () => {
    expect(dhtNodeIdPath()).toContain("torrentx");
    expect(dhtNodeIdPath()).toContain("dht-node-id");
  });
});

describe("public tracker list", () => {
  it("contains no WebSocket trackers, which a TCP-only client cannot use", () => {
    expect(PUBLIC_TRACKERS.some((tracker) => tracker.startsWith("wss://"))).toBe(false);
  });

  it("contains no known-dead entries", () => {
    const dead = [
      "http://tracker.openbittorrent.com:80/announce",
      "udp://tracker.tiny-vps.com:6969/announce",
      "http://tracker.files.fm:6969/announce",
      "http://tracker.bt4g.com:2095/announce",
    ];
    for (const entry of dead) expect(PUBLIC_TRACKERS).not.toContain(entry);
  });

  it("keeps the trackers that actually reported peers", () => {
    expect(PUBLIC_TRACKERS).toContain("udp://open.stealth.si:80/announce");
    expect(PUBLIC_TRACKERS).toContain("udp://tracker.opentrackr.org:1337/announce");
    expect(PUBLIC_TRACKERS).toContain("udp://tracker.torrent.eu.org:451/announce");
  });
});

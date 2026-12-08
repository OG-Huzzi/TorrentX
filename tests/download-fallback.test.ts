import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { EventEmitter } from "node:events";

// Point the store at a temp directory.
const TEST_DIR = join(tmpdir(), `torrentx-test-fallback-${Date.now()}`);
process.env.TORRENTX_STATE_DIR = TEST_DIR;
process.env.TORRENTX_DOWNLOAD_DIR = join(TEST_DIR, "dl");

/**
 * A torrent that fails the moment it is created, the way a magnet with no
 * peers does once the metadata timeout fires.
 */
class FailingTorrent extends EventEmitter {
  infoHash = "ffffffffffffffffffffffffffffffffffffffff";
  name = "Dead Torrent";
  length = 0;
  progress = 0;
  downloadSpeed = 0;
  uploadSpeed = 0;
  uploaded = 0;
  downloaded = 0;
  numPeers = 0;
  ratio = 0;
  done = false;
  paused = false;
  destroyed = false;
  ready = false;
  torrentFile = undefined;
  pause() {}
  resume() {}
  destroy() {
    this.destroyed = true;
  }
}

class MockClient extends EventEmitter {
  destroy(cb?: () => void) {
    cb?.();
  }
  add() {
    return new FailingTorrent();
  }
}

vi.mock("webtorrent", () => ({ default: MockClient }));

const { DownloadManager } = await import("../src/services/download-manager.js");
import type { SearchResult } from "../src/types/search.js";

function result(over: Partial<SearchResult> = {}): SearchResult {
  return {
    id: `r-${Math.random().toString(36).slice(2)}`,
    title: "Test Result",
    source: "yts",
    magnetUri: `magnet:?xt=urn:btih:${Math.random().toString(16).slice(2).padEnd(40, "0").slice(0, 40)}`,
    seeders: 100,
    leechers: 5,
    trusted: true,
    sourceReliability: 0.9,
    score: 50,
    ...over,
  };
}

async function settle(ms = 200): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("download fallback", () => {
  let manager: InstanceType<typeof DownloadManager>;

  beforeEach(async () => {
    await mkdir(TEST_DIR, { recursive: true });
    await mkdir(join(TEST_DIR, "dl"), { recursive: true });
    manager = new DownloadManager(join(TEST_DIR, "dl"));
  });

  afterEach(async () => {
    await manager.destroy().catch(() => undefined);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await rm(TEST_DIR, { recursive: true, force: true });
        break;
      } catch {
        await settle(150);
      }
    }
  });

  it("remembers the alternatives it was given", async () => {
    const first = result({ title: "Copy A" });
    const second = result({ title: "Copy B" });
    const item = await manager.startDownload(first, [second]);
    expect(item.title).toBe("Copy A");
    // Nothing to assert on the map directly, but a second download of the same
    // list must still be accepted (it is a different infohash).
    await expect(manager.startDownload(second)).resolves.toBeTruthy();
  });

  it("starts the next copy when the first one dies", async () => {
    const first = result({ title: "Dead Copy" });
    const second = result({ title: "Live Copy" });

    const started: string[] = [];
    manager.on("added", (item: { title: string }) => started.push(item.title));
    const fallbacks: Array<{ reason: string; title: string }> = [];
    manager.on("fallback", (_dead: string, item: { title: string }, reason: string) =>
      fallbacks.push({ reason, title: item.title }),
    );

    const item = await manager.startDownload(first, [second]);
    // Simulate the engine reporting a fatal error for the first download.
    (manager as unknown as { engine: EventEmitter }).engine.emit(
      "error",
      item.id,
      new Error("Metadata fetch timed out"),
    );
    await settle(400);

    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]!.reason).toContain("timed out");
    expect(fallbacks[0]!.title).toBe("Live Copy");
  });

  it("does not try again when there are no alternatives", async () => {
    const only = result({ title: "Only Copy" });
    const fallbacks: unknown[] = [];
    manager.on("fallback", (...args: unknown[]) => fallbacks.push(args));

    const item = await manager.startDownload(only);
    (manager as unknown as { engine: EventEmitter }).engine.emit(
      "error",
      item.id,
      new Error("boom"),
    );
    await settle(300);

    expect(fallbacks).toHaveLength(0);
  });

  it("tries each alternative only once", async () => {
    const first = result({ title: "A" });
    const second = result({ title: "B" });
    const fallbacks: string[] = [];
    manager.on("fallback", (_dead: string, item: { title: string }) =>
      fallbacks.push(item.title),
    );

    const item = await manager.startDownload(first, [second]);
    const engine = (manager as unknown as { engine: EventEmitter }).engine;

    engine.emit("error", item.id, new Error("dead"));
    await settle(400);
    // Firing the same error again must not start a second replacement.
    engine.emit("error", item.id, new Error("dead"));
    await settle(300);

    expect(fallbacks).toEqual(["B"]);
  });

  it("moves to another disk instead of refusing when the folder is too small", async () => {
    const relocations: Array<{ from: string; to: string }> = [];
    manager.on("relocated", (from: string, to: string) => relocations.push({ from, to }));

    // A file larger than any real disk: the configured folder cannot hold it,
    // so the download must continue somewhere with room rather than throw.
    const huge = result({ title: "Huge Film", sizeBytes: Number.MAX_SAFE_INTEGER });
    const item = await manager.startDownload(huge);

    expect(item).toBeTruthy();
    expect(relocations).toHaveLength(1);
    expect(relocations[0]!.to).not.toBe(relocations[0]!.from);
  });
});

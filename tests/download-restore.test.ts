import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { EventEmitter } from "node:events";

const TEST_DIR = join(tmpdir(), `torrentx-test-restore-${Date.now()}`);
process.env.TORRENTX_STATE_DIR = TEST_DIR;
process.env.TORRENTX_DOWNLOAD_DIR = join(TEST_DIR, "dl");

class MockTorrent extends EventEmitter {
  infoHash = "deadbeef01234567890deadbeef01234567890ab";
  name = "Mock";
  length = 1000;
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
  ready = true;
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
    return new MockTorrent();
  }
}

vi.mock("webtorrent", () => ({ default: MockClient }));

const { DownloadManager } = await import("../src/services/download-manager.js");
const { DownloadStore } = await import("../src/services/download-store.js");

function record(over: Record<string, unknown> = {}) {
  return {
    id: "dl-abc123",
    magnetUri: "magnet:?xt=urn:btih:abc123&dn=Some.Film",
    title: "Some Film",
    source: "yts",
    downloadPath: join(TEST_DIR, "dl"),
    status: "downloading",
    addedAt: new Date().toISOString(),
    totalBytes: 1000,
    downloadedBytes: 0,
    ...over,
  };
}

describe("restore", () => {
  beforeEach(async () => {
    await rm(TEST_DIR, { recursive: true, force: true });
    await mkdir(join(TEST_DIR, "dl"), { recursive: true });
  });

  afterEach(async () => {
    await rm(TEST_DIR, { recursive: true, force: true }).catch(() => undefined);
  });

  async function seed(records: unknown[]): Promise<void> {
    await mkdir(TEST_DIR, { recursive: true });
    await writeFile(
      join(TEST_DIR, "downloads.json"),
      JSON.stringify({ version: 1, records }),
      "utf8",
    );
  }

  it("resumes a download whose folder still exists", async () => {
    await seed([record()]);
    const manager = new DownloadManager(join(TEST_DIR, "dl"));
    await manager.restore();

    const item = manager.getDownloads().find((entry) => entry.id === "dl-abc123");
    expect(item?.status).not.toBe("error");
    await manager.destroy().catch(() => undefined);
  });

  it("marks a download as failed when its folder was deleted, instead of re-downloading it", async () => {
    const gone = join(TEST_DIR, "deleted-folder");
    await seed([record({ downloadPath: gone })]);

    const manager = new DownloadManager(join(TEST_DIR, "dl"));
    await manager.restore();

    const item = manager.getDownloads().find((entry) => entry.id === "dl-abc123");
    expect(item?.status).toBe("error");
    expect(item?.errorMessage).toContain("no longer exists");
    // The folder must not be recreated: that would silently re-download a film
    // the person has already deleted.
    await expect(import("node:fs/promises").then((fs) => fs.access(gone))).rejects.toThrow();
    await manager.destroy().catch(() => undefined);
  });

  it("does the same for queued downloads", async () => {
    await seed([record({ id: "dl-queued", status: "queued", downloadPath: join(TEST_DIR, "nope") })]);
    const manager = new DownloadManager(join(TEST_DIR, "dl"));
    await manager.restore();

    const item = manager.getDownloads().find((entry) => entry.id === "dl-queued");
    expect(item?.status).toBe("error");
    await manager.destroy().catch(() => undefined);
  });

  it("leaves completed downloads alone", async () => {
    await seed([record({ id: "dl-done", status: "completed" })]);
    const manager = new DownloadManager(join(TEST_DIR, "dl"));
    await manager.restore();

    const item = manager.getDownloads().find((entry) => entry.id === "dl-done");
    expect(item?.status).toBe("completed");
    await manager.destroy().catch(() => undefined);
  });
});

// Keep the import used: the store is the thing being exercised through the
// manager, and this guards against it being tree-shaken out of the test.
void DownloadStore;

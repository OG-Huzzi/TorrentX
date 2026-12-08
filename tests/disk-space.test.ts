import os from "node:os";
import path from "node:path";
import { access, mkdtemp } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  COMFORTABLE_FREE_BYTES,
  bestDownloadDir,
  candidateRoots,
  chooseDownloadDir,
  measureDisks,
  uniqueByFilesystem,
  type DiskCandidate,
} from "../src/services/disk-space.js";

function disk(over: Partial<DiskCandidate> = {}): DiskCandidate {
  return {
    path: "/mnt/a",
    freeBytes: 100 * 1024 * 1024 * 1024,
    totalBytes: 500 * 1024 * 1024 * 1024,
    writable: true,
    origin: "mount",
    ...over,
  };
}

describe("candidateRoots", () => {
  it("offers a home Downloads folder first", () => {
    const roots = candidateRoots("linux", path.join(path.sep, "home", "kid"));
    expect(roots[0]?.origin).toBe("home");
    expect(roots[0]?.path.endsWith("Downloads")).toBe(true);
  });

  it("offers named subfolders on every Windows drive, never a bare root", () => {
    const roots = candidateRoots("win32", "C:\\Users\\kid");
    const drives = roots.filter((root) => root.origin === "drive");
    expect(drives.length).toBeGreaterThan(10);
    // Films must not land next to the drive's own files.
    expect(drives.every((root) => root.path.endsWith("TorrentX"))).toBe(true);
    expect(drives.some((root) => root.path.startsWith("D:"))).toBe(true);
  });

  it("offers external mounts elsewhere", () => {
    const roots = candidateRoots("darwin", "/Users/kid");
    expect(roots.some((root) => root.path === "/Volumes")).toBe(true);
  });
});

describe("measureDisks", () => {
  it("measures a real folder", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-disk-"));
    const measured = await measureDisks([{ path: directory, origin: "test" }]);
    expect(measured).toHaveLength(1);
    expect(measured[0]!.freeBytes).toBeGreaterThan(0);
    expect(measured[0]!.totalBytes).toBeGreaterThan(0);
    expect(measured[0]!.writable).toBe(true);
  });

  it("never creates anything while measuring", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-disk-"));
    const notYet = path.join(directory, "TorrentX");
    await measureDisks([{ path: notYet, origin: "test" }]);
    // Measuring is read-only: the folder is created only when it is chosen.
    await expect(access(notYet)).rejects.toThrow();
  });

  it("measures a folder that has not been created yet, via its parent", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-disk-"));
    const notYet = path.join(directory, "TorrentX");
    const measured = await measureDisks([{ path: notYet, origin: "test" }]);
    expect(measured).toHaveLength(1);
    expect(measured[0]!.freeBytes).toBeGreaterThan(0);
    expect(measured[0]!.writable).toBe(true);
  });
});

describe("bestDownloadDir", () => {
  it("picks the roomiest writable disk", () => {
    const best = bestDownloadDir([
      disk({ path: "/mnt/small", freeBytes: 5 * 1024 * 1024 * 1024 }),
      disk({ path: "/mnt/big", freeBytes: 900 * 1024 * 1024 * 1024 }),
    ]);
    expect(best?.path).toBe("/mnt/big");
  });

  it("never picks a read-only disk, however big", () => {
    const best = bestDownloadDir([
      disk({ path: "/mnt/ro", freeBytes: 9e12, writable: false }),
      disk({ path: "/mnt/rw", freeBytes: 1e9 }),
    ]);
    expect(best?.path).toBe("/mnt/rw");
  });

  it("prefers a comfortable disk over a merely-big one", () => {
    const best = bestDownloadDir([
      disk({ path: "/mnt/tight", freeBytes: COMFORTABLE_FREE_BYTES + 1 }),
      disk({ path: "/mnt/huge", freeBytes: COMFORTABLE_FREE_BYTES * 10 }),
    ]);
    expect(best?.path).toBe("/mnt/huge");
  });

  it("returns nothing when every disk is read-only", () => {
    expect(bestDownloadDir([disk({ writable: false })])).toBeUndefined();
  });
});

describe("uniqueByFilesystem", () => {
  it("collapses folders that live on the same disk", () => {
    const unique = uniqueByFilesystem([
      disk({ path: "/mnt/a" }),
      disk({ path: "/mnt/a/Downloads" }),
      disk({ path: "/mnt/b", totalBytes: 9e12 }),
    ]);
    expect(unique.map((entry) => entry.path)).toEqual(["/mnt/a", "/mnt/b"]);
  });
});

describe("chooseDownloadDir", () => {
  it("keeps the configured folder when it has room", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-disk-"));
    const choice = await chooseDownloadDir({ preferred: directory, requiredBytes: 1024 });
    expect(choice.changed).toBe(false);
    expect(choice.dir).toBe(directory);
  });

  it("moves somewhere with room when the target cannot hold the file", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-disk-"));
    // Ask for more than any disk could hold: the configured folder cannot
    // satisfy it, so the roomiest writable alternative is chosen.
    const choice = await chooseDownloadDir({
      preferred: directory,
      requiredBytes: Number.MAX_SAFE_INTEGER,
    });
    expect(choice.changed).toBe(true);
    expect(choice.dir).not.toBe(directory);
    expect(choice.freeBytes).toBeGreaterThan(0);
  });
});

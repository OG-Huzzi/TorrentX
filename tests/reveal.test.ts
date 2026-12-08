import os from "node:os";
import path from "node:path";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  isWatchable,
  openPathCommand,
  playableFileFor,
  revealPathCommand,
  revealTargetFor,
} from "../src/services/reveal.js";
import type { DownloadItem } from "../src/types/download.js";

function item(over: Partial<DownloadItem> = {}): DownloadItem {
  return {
    id: "d1",
    magnetUri: "magnet:?xt=urn:btih:0000000000000000000000000000000000000001",
    title: "Some.Film.2021.1080p",
    source: "demo",
    downloadPath: path.join(os.tmpdir(), "does-not-exist-torrentx"),
    status: "completed",
    addedAt: new Date().toISOString(),
    totalBytes: 1,
    downloadedBytes: 1,
    liveProgress: undefined,
    ...over,
  };
}

describe("revealTargetFor", () => {
  it("points at a single-file download", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-reveal-"));
    const file = path.join(directory, "Some.Film.2021.1080p.mkv");
    await writeFile(file, "x");

    const target = revealTargetFor(item({ downloadPath: directory, title: "Some.Film.2021.1080p.mkv" }));
    expect(target.path).toBe(file);
    expect(target.isDirectory).toBe(false);
  });

  it("points at a multi-file torrent folder", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-reveal-"));
    const folder = path.join(directory, "Some.Show.S01");
    await mkdir(folder);

    const target = revealTargetFor(item({ downloadPath: directory, title: "Some.Show.S01" }));
    expect(target.path).toBe(folder);
    expect(target.isDirectory).toBe(true);
  });

  it("falls back to the download folder when the item is not on disk", () => {
    const target = revealTargetFor(item({ title: "Missing.Release" }));
    expect(target.path).toBe(item().downloadPath);
    expect(target.isDirectory).toBe(true);
  });
});

describe("playableFileFor", () => {
  it("finds the video inside a finished multi-file torrent", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-reveal-"));
    const folder = path.join(directory, "Sintel");
    await mkdir(folder);
    await writeFile(path.join(folder, "Sintel.en.srt"), "subs");
    await writeFile(path.join(folder, "Sintel.mp4"), "video");

    const video = playableFileFor(item({ downloadPath: directory, title: "Sintel" }));
    expect(video).toBe(path.join(folder, "Sintel.mp4"));
  });

  it("returns undefined when there is no video", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-reveal-"));
    const folder = path.join(directory, "Docs");
    await mkdir(folder);
    await writeFile(path.join(folder, "readme.txt"), "hi");

    expect(playableFileFor(item({ downloadPath: directory, title: "Docs" }))).toBeUndefined();
  });
});

describe("isWatchable", () => {
  it("is true only once the transfer finished", () => {
    expect(isWatchable(item({ status: "completed" }))).toBe(true);
    expect(isWatchable(item({ status: "seeding" }))).toBe(true);
    expect(isWatchable(item({ status: "downloading" }))).toBe(false);
    expect(isWatchable(item({ status: "error" }))).toBe(false);
  });
});

describe("open commands", () => {
  it("uses explorer on Windows so titles with & are not re-parsed", () => {
    expect(openPathCommand("C:\\a\\b.mkv", "win32")).toEqual(["explorer.exe", ["C:\\a\\b.mkv"]]);
  });

  it("uses open and xdg-open elsewhere", () => {
    expect(openPathCommand("/a/b.mkv", "darwin")).toEqual(["open", ["/a/b.mkv"]]);
    expect(openPathCommand("/a/b.mkv", "linux")).toEqual(["xdg-open", ["/a/b.mkv"]]);
  });

  it("reveals the containing folder", () => {
    expect(revealPathCommand("C:\\a\\b.mkv", "win32")).toEqual(["explorer.exe", ["/select,C:\\a\\b.mkv"]]);
    expect(revealPathCommand("/a/b.mkv", "darwin")).toEqual(["open", ["-R", "/a/b.mkv"]]);
    expect(revealPathCommand("/a/b.mkv", "linux")).toEqual(["xdg-open", ["/a"]]);
  });
});

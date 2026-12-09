import os from "node:os";
import path from "node:path";
import { mkdtemp } from "node:fs/promises";
import { render } from "ink-testing-library";
import { describe, expect, it } from "vitest";
import { TorrentXApp } from "../src/ui/app.js";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { CacheService } from "../src/services/cache-service.js";
import { createResult } from "../src/sources/source-utils.js";
import type { CatalogTitle } from "../src/sources/cinemeta.js";
import type { SourceAdapter } from "../src/types/search.js";
import { offlineCatalog } from "./helpers/catalog.js";

async function waitFor(assertion: () => void, timeoutMs = 2_000): Promise<void> {
  const startedAt = Date.now();
  let lastError: unknown;
  while (Date.now() - startedAt < timeoutMs) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  throw lastError;
}

function demoSources(): SourceAdapter[] {
  const movie: SourceAdapter = {
    id: "demo",
    name: "Demo",
    reliability: 0.9,
    mediaTypes: ["other"],
    regions: ["global"],
    async search() {
      return [
        createResult({
          title: "Ubuntu Linux ISO",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 42,
        }),
      ];
    },
  };
  return [movie];
}

function releaseSources(): SourceAdapter[] {
  const hash = (seed: number) => seed.toString(16).padStart(40, "0");
  const releases: SourceAdapter = {
    id: "demo",
    name: "Demo",
    reliability: 0.9,
    mediaTypes: ["movie"],
    regions: ["global"],
    async search() {
      return [
        createResult({
          title: "Dune (2021) 2160p BluRay x265",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 900,
          sizeBytes: 7_000_000_000,
          quality: "2160p",
          magnetUri: `magnet:?xt=urn:btih:${hash(1)}&dn=dune2160`,
        }),
        createResult({
          title: "Dune (2021) 1080p WEB-DL x264",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 400,
          sizeBytes: 3_000_000_000,
          quality: "1080p",
          magnetUri: `magnet:?xt=urn:btih:${hash(2)}&dn=dune1080`,
        }),
        createResult({
          title: "Dune (2021) 720p HDRip x264",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 30,
          sizeBytes: 900_000_000,
          quality: "720p",
          magnetUri: `magnet:?xt=urn:btih:${hash(3)}&dn=dune720`,
        }),
      ];
    },
  };
  return [releases];
}

function seriesSources(): SourceAdapter[] {
  const hash = (seed: number) => seed.toString(16).padStart(40, "0");
  const episodes: SourceAdapter = {
    id: "demo",
    name: "Demo",
    reliability: 0.9,
    mediaTypes: ["tv"],
    regions: ["global"],
    async search() {
      return [
        createResult({
          title: "The.Office.US.S01.1080p.BluRay.x265",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 300,
          sizeBytes: 20_000_000_000,
          quality: "1080p",
          magnetUri: `magnet:?xt=urn:btih:${hash(11)}&dn=s01`,
        }),
        createResult({
          title: "The.Office.US.S02.1080p.BluRay.x265",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 250,
          sizeBytes: 21_000_000_000,
          quality: "1080p",
          magnetUri: `magnet:?xt=urn:btih:${hash(12)}&dn=s02`,
        }),
        createResult({
          title: "The.Office.US.S03.1080p.BluRay.x265",
          source: "demo",
          sourceReliability: 0.9,
          seeders: 200,
          sizeBytes: 22_000_000_000,
          quality: "1080p",
          magnetUri: `magnet:?xt=urn:btih:${hash(13)}&dn=s03`,
        }),
      ];
    },
  };
  return [episodes];
}

async function makeEngine(
  sources: SourceAdapter[],
  titles: CatalogTitle[] = [],
): Promise<SearchEngine> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-tui-test-"));
  const config = createConfig({ tmdbApiKey: undefined, omdbApiKey: undefined });
  return new SearchEngine(
    sources,
    config,
    new CacheService(config.cacheTtlMs, directory),
    undefined,
    offlineCatalog(titles),
  );
}

describe("TorrentXApp", () => {
  it("opens on a search field and falls back to results when no title matches", async () => {
    const engine = await makeEngine(demoSources());
    const app = render(<TorrentXApp engine={engine} options={{ cache: false, enrich: false }} />);

    expect(app.lastFrame()).toContain("Type a movie or show name");
    await new Promise((resolve) => setTimeout(resolve, 10));
    app.stdin.write("ubuntu");
    await new Promise((resolve) => setTimeout(resolve, 10));
    app.stdin.write("\r");

    await waitFor(() => {
      expect(app.lastFrame()).toContain("Ubuntu Linux ISO");
      expect(app.lastFrame()).toContain("42");
    });
    app.unmount();
  });

  it("guides from a typed name to a title, then to three download choices", async () => {
    const dune: CatalogTitle = {
      imdbId: "tt1160419",
      type: "movie",
      name: "Dune",
      year: 2021,
      rating: 8,
    };
    const engine = await makeEngine(releaseSources(), [dune]);
    const app = render(<TorrentXApp engine={engine} options={{ cache: false, enrich: false }} />);

    app.stdin.write("dune");
    await new Promise((resolve) => setTimeout(resolve, 10));
    app.stdin.write("\r");

    // Step 1: the picker asks which Dune.
    await waitFor(() => {
      expect(app.lastFrame()).toContain("Which one?");
      expect(app.lastFrame()).toContain("Dune (2021)");
    });

    // Step 2: choosing it searches for exactly that film.
    app.stdin.write("\r");
    await waitFor(() => {
      expect(app.lastFrame()).toContain("BEST");
      expect(app.lastFrame()).toContain("GOOD");
      expect(app.lastFrame()).toContain("SMALL");
      expect(app.lastFrame()).toContain("ALL");
    });

    app.unmount();
  });

  it("shows a help screen that fits and stays readable", async () => {
    const engine = await makeEngine(demoSources());
    const app = render(<TorrentXApp engine={engine} options={{ cache: false, enrich: false }} />);
    await new Promise((resolve) => setTimeout(resolve, 20));

    app.stdin.write("?");
    await waitFor(() => {
      const frame = app.lastFrame() ?? "";
      expect(frame).toContain("The easy path");
      expect(frame).toContain("Actions");
      expect(frame).toContain("In the downloads panel");
      // As a single tall column the content overflowed and Ink clipped lines
      // into each other, producing text like "new todayreleases".
      expect(frame).not.toMatch(/todayreleases/);
      expect(frame).not.toMatch(/magnetrent client/);
      expect(frame).not.toMatch(/Quitownloads/);
    });

    app.unmount();
  });

  it("renders the downloads panel without crashing on any key", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-tui-dl-"));
    process.env.TORRENTX_STATE_DIR = directory;
    const { DownloadManager } = await import("../src/services/download-manager.js");
    const manager = new DownloadManager(path.join(directory, "dl"));
    await manager.restore().catch(() => undefined);

    const engine = await makeEngine(demoSources());
    const app = render(
      <TorrentXApp
        engine={engine}
        options={{ cache: false, enrich: false }}
        downloadManager={manager}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    // Reach a non-splash screen first: `w` is a search character on the splash.
    app.stdin.write("\r");
    await waitFor(() => {
      expect(app.lastFrame()).toContain("No working copies found");
    });

    app.stdin.write("w");
    await waitFor(() => {
      expect(app.lastFrame()).toContain("No downloads yet");
    });
    // Every key the panel handles must be safe on an empty list.
    for (const key of ["\u001b[A", "\u001b[B", "p", "x", "t", "s", "o", "\r"]) {
      app.stdin.write(key);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(app.lastFrame()).toContain("No downloads yet");

    app.unmount();
    await manager.destroy().catch(() => undefined);
  });

  it("offers a row per season for a show instead of quality tiers", async () => {
    const office: CatalogTitle = {
      imdbId: "tt0386676",
      type: "series",
      name: "The Office",
      year: 2005,
      rating: 9,
    };
    const engine = await makeEngine(seriesSources(), [office]);
    const app = render(<TorrentXApp engine={engine} options={{ cache: false, enrich: false }} />);

    app.stdin.write("the office");
    await new Promise((resolve) => setTimeout(resolve, 10));
    app.stdin.write("\r");

    await waitFor(() => {
      expect(app.lastFrame()).toContain("Which one?");
    });

    app.stdin.write("\r");
    await waitFor(() => {
      // Every season the results cover is reachable in one list.
      expect(app.lastFrame()).toContain("Season 1");
      expect(app.lastFrame()).toContain("Season 2");
      expect(app.lastFrame()).toContain("Season 3");
      // …and the full list is still one keypress away.
      expect(app.lastFrame()).toContain("ALL");
      // A show must never be presented as three quality tiers.
      expect(app.lastFrame()).not.toContain("sharpest picture");
    });

    app.unmount();
  });

  it("opens downloads from the splash screen via Ctrl+D and returns on Esc", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "torrentx-tui-ctrld-"));
    process.env.TORRENTX_STATE_DIR = directory;
    const { DownloadManager } = await import("../src/services/download-manager.js");
    const manager = new DownloadManager(path.join(directory, "dl"));
    await manager.restore().catch(() => undefined);

    const engine = await makeEngine(demoSources());
    const app = render(
      <TorrentXApp
        engine={engine}
        options={{ cache: false, enrich: false }}
        downloadManager={manager}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(app.lastFrame()).toContain("^d");

    // Ctrl+D opens downloads straight from the initial splash screen.
    app.stdin.write("\u0004");
    await waitFor(() => {
      expect(app.lastFrame()).toContain("No downloads yet");
    });

    // Esc returns to the splash screen rather than an empty results table.
    app.stdin.write("\u001b");
    await waitFor(() => {
      expect(app.lastFrame()).toContain("Type a movie or show name");
    });

    app.unmount();
    await manager.destroy().catch(() => undefined);
  });
});

import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import type { SearchEngine } from "../core/search-engine.js";
import { HttpClient } from "../services/http-client.js";
import { SubtitleService, subtitleQuery } from "../services/subtitles.js";
import type { TorrentXConfig } from "../types/config.js";

export interface SubsCliOptions {
  language?: string;
  out?: string;
  limit?: string;
  json?: boolean;
}

/**
 * `torrentx subs "parasite"` — find subtitles for a film.
 *
 * Resolves the title first (so "parasite" is the 2019 film, not something
 * else), then asks OpenSubtitles. With `--out` the best match is written to
 * that file; without it the candidates are listed.
 */
export async function executeSubs(
  engine: SearchEngine,
  config: TorrentXConfig,
  queryParts: string[],
  options: SubsCliOptions,
): Promise<void> {
  const query = queryParts.join(" ").trim();
  if (!query) throw new Error("A film or show name is required.");

  const service = new SubtitleService(new HttpClient(config));
  const language = options.language ?? "en";

  // Resolve to a canonical work so the lookup is exact.
  const canonical = await engine.getCatalog().best(query).catch(() => undefined);
  const title = canonical?.name ?? query;
  const started = Date.now();

  const candidates = await service.find({
    ...(canonical?.imdbId ? { imdbId: canonical.imdbId } : {}),
    title: subtitleQuery(title),
    language,
  });

  if (options.json) {
    console.log(
      JSON.stringify(
        { query, resolved: canonical ?? null, language, candidates, durationMs: Date.now() - started },
        null,
        2,
      ),
    );
    return;
  }

  if (candidates.length === 0) {
    console.log(`No ${language} subtitles found for "${title}".`);
    return;
  }

  const limit = Number(options.limit ?? 10);
  if (!options.out) {
    console.log(`Subtitles for ${title}${canonical?.year ? ` (${canonical.year})` : ""} [${language}]`);
    for (const [index, candidate] of candidates.slice(0, limit).entries()) {
      console.log(
        `  ${String(index + 1).padStart(2)}) ${candidate.fileName}  ` +
          `${candidate.downloads.toLocaleString("en-US")} downloads` +
          `${candidate.matchedById ? "  (exact match)" : ""}`,
      );
    }
    console.log(`\nSave one with: torrentx subs "${query}" --out <file.srt>`);
    return;
  }

  const best = candidates[0]!;
  const text = await service.fetchText(best);
  await writeFile(options.out, text, "utf8");
  console.log(
    `Saved ${best.fileName} (${text.length} chars, ${best.downloads.toLocaleString("en-US")} downloads) to ${options.out}`,
  );
}

/** Where a sidecar subtitle belongs for a video file. */
export function sidecarPath(videoPath: string, language: string): string {
  const index = videoPath.lastIndexOf(".");
  const stem = index > 0 ? videoPath.slice(0, index) : videoPath;
  return join(`${stem}.${language.slice(0, 3)}.srt`);
}

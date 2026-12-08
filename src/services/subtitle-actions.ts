import { HttpClient } from "./http-client.js";
import { SubtitleService, hasSubtitleBeside, subtitleQuery } from "./subtitles.js";
import { createConfig } from "../core/config.js";
import type { TorrentXConfig } from "../types/config.js";

/**
 * Fetch subtitles for a downloaded video and drop them beside it.
 *
 * The whole point is that nothing needs configuring: the film name comes from
 * the torrent, the language defaults to English, and the file lands where
 * every player looks for it. Returns the saved path, or undefined when no
 * subtitle could be found.
 */
export async function fetchSubtitleFor(
  videoPath: string,
  torrentTitle: string,
  options: {
    language?: string;
    overwrite?: boolean;
    config?: TorrentXConfig;
    http?: HttpClient;
  } = {},
): Promise<string | undefined> {
  if (options.overwrite !== true && (await hasSubtitleBeside(videoPath))) {
    return undefined;
  }

  const ownsClient = !options.http;
  const http = options.http ?? new HttpClient(options.config ?? createConfig());
  try {
    const service = new SubtitleService(http);
    const language = options.language ?? "en";

    const candidates = await service.find({
      title: subtitleQuery(torrentTitle),
      language,
    });
    const best = candidates[0];
    if (!best) return undefined;

    const text = await service.fetchText(best);
    if (text.trim().length === 0) return undefined;
    return await service.saveBesideVideo(videoPath, text, language);
  } finally {
    if (ownsClient) {
      await http.destroy().catch(() => undefined);
    }
  }
}

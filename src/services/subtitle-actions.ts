import { HttpClient } from "./http-client.js";
import { SubtitleService, hasSubtitleBeside, subtitleQuery } from "./subtitles.js";
import { createConfig } from "../core/config.js";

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
  options: { language?: string; overwrite?: boolean } = {},
): Promise<string | undefined> {
  if (options.overwrite !== true && (await hasSubtitleBeside(videoPath))) {
    return undefined;
  }

  const config = createConfig();
  const service = new SubtitleService(new HttpClient(config));
  const language = options.language ?? "en";

  const candidates = await service.find({
    title: subtitleQuery(torrentTitle),
    language,
  });
  const best = candidates[0];
  if (!best) return undefined;

  const text = await service.fetchText(best);
  if (text.trim().length === 0) return undefined;
  return service.saveBesideVideo(videoPath, text, language);
}

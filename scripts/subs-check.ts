/** Live proof that subtitles can be found and saved beside a video. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConfig } from "../src/core/config.js";
import { HttpClient } from "../src/services/http-client.js";
import { SubtitleService, subtitleQuery } from "../src/services/subtitles.js";
import { fetchSubtitleFor } from "../src/services/subtitle-actions.js";

const config = createConfig();
const service = new SubtitleService(new HttpClient(config));

const cases: Array<{ imdbId?: string; title: string; language?: string }> = [
  { imdbId: "tt1160419", title: "Dune 2021 2160p HMAX WEB-DL", language: "en" },
  { title: "Parasite 2019 1080p BluRay", language: "en" },
  { imdbId: "tt6751668", title: "Parasite", language: "es" },
];

for (const testCase of cases) {
  const started = Date.now();
  const found = await service.find(testCase);
  console.log(
    `\n${testCase.title}  (${testCase.language ?? "en"})  -> ${found.length} subtitles in ${Date.now() - started}ms`,
  );
  if (found.length === 0) continue;
  const best = found[0]!;
  console.log(
    `  best: ${best.fileName}  [${best.language}]  ${best.downloads} downloads  ` +
      `matchedById=${best.matchedById}`,
  );

  const text = await service.fetchText(best);
  console.log(`  fetched ${text.length} chars; first cue:`);
  console.log(`    ${text.split("\n").slice(0, 3).join(" | ")}`);

  // Prove it lands where a player will find it.
  const directory = await mkdtemp(join(tmpdir(), "torrentx-subs-"));
  const video = join(directory, "Some.Film.2021.1080p.mkv");
  await writeFile(video, "not a real video");
  const saved = await service.saveBesideVideo(video, text, "en");
  const written = await readFile(saved, "utf8");
  console.log(`  saved: ${saved} (${written.length} chars)`);
  await rm(directory, { recursive: true, force: true });
}

console.log(`\nsubtitleQuery("Dune.2021.2160p.HMAX.WEB-DL.DDP5.1.HDR.HEVC-EVO[TGx]")`);
console.log(`  -> "${subtitleQuery("Dune.2021.2160p.HMAX.WEB-DL.DDP5.1.HDR.HEVC-EVO[TGx]")}"`);

// The path the TUI actually uses: one call, subtitles land beside the video.
{
  const directory = await mkdtemp(join(tmpdir(), "torrentx-subs-action-"));
  const video = join(directory, "Parasite.2019.1080p.BluRay.x264.mkv");
  await writeFile(video, "placeholder");
  const started = Date.now();
  const saved = await fetchSubtitleFor(video, "Parasite.2019.1080p.BluRay.x264-REGRET", {
    overwrite: true,
  });
  console.log(`\nfetchSubtitleFor -> ${saved ?? "nothing found"}  (${Date.now() - started}ms)`);
  if (saved) {
    const text = await readFile(saved, "utf8");
    console.log(`  ${text.length} chars, ${text.split("\n").length} lines beside the video`);
  }
  await rm(directory, { recursive: true, force: true });
}

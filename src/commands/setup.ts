import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { saveUserConfig } from "../core/config-file.js";
import {
  COMFORTABLE_FREE_BYTES,
  bestDownloadDir,
  measureDisks,
  uniqueByFilesystem,
  type DiskCandidate,
} from "../services/disk-space.js";
import { formatSize } from "../utils/size.js";

export interface SetupOptions {
  /** Non-interactive: use this folder. */
  dir?: string | undefined;
  /** Non-interactive: accept the roomiest folder. */
  yes?: boolean;
  /** Print what would happen without writing anything. */
  dryRun?: boolean;
  /** The folder currently in effect, so setup can leave a good one alone. */
  current?: string | undefined;
}

/**
 * `torrentx setup` — the one question that stops people downloading.
 *
 * A new install writes to ~/Downloads, which on a laptop with a small system
 * drive is often the one place there is no room. TorrentX then refuses to
 * download with a message the person cannot act on. This command lists every
 * disk that has space and remembers the choice.
 */
export async function executeSetup(options: SetupOptions = {}): Promise<void> {
  const candidates = uniqueByFilesystem(await measureDisks());

  if (options.dir) {
    const chosen = resolve(options.dir);
    await mkdir(chosen, { recursive: true });
    if (options.dryRun) {
      console.log(`Would set the download folder to ${chosen}`);
      return;
    }
    const file = saveUserConfig({ downloadDir: chosen });
    console.log(`Downloads will be saved to ${chosen}`);
    console.log(`Saved in ${file}`);
    return;
  }

  if (candidates.length === 0) {
    console.log("Could not read any disk. Set TORRENTX_DOWNLOAD_DIR to a folder you can write to.");
    return;
  }

  const best = bestDownloadDir(candidates);
  if (options.yes) {
    // A folder that already has room stays: re-running setup must not move
    // downloads just because another disk happens to be bigger today.
    const current = options.current
      ? await measureDisks([{ path: options.current, origin: "current" }])
      : [];
    const keep =
      current.find(
        (candidate) => candidate.writable && candidate.freeBytes >= COMFORTABLE_FREE_BYTES,
      ) ?? undefined;
    const target = keep ?? best;
    if (!target) {
      console.log("No writable folder found. Set TORRENTX_DOWNLOAD_DIR manually.");
      return;
    }
    if (options.dryRun) {
      console.log(
        keep
          ? `Keeping the current download folder ${target.path} (${formatSize(target.freeBytes)} free)`
          : `Would set the download folder to ${target.path}`,
      );
      return;
    }
    if (keep) {
      console.log(
        `Downloads already go to ${target.path} (${formatSize(target.freeBytes)} free) — nothing to change.`,
      );
      return;
    }
    const file = saveUserConfig({ downloadDir: target.path });
    console.log(`Downloads will be saved to ${target.path} (${formatSize(target.freeBytes)} free)`);
    console.log(`Saved in ${file}`);
    return;
  }

  // Interactive: show every disk with room and let the person pick.
  const ranked = [...candidates].sort((a, b) => b.freeBytes - a.freeBytes);
  console.log("Where should downloads go?\n");
  ranked.forEach((candidate, index) => {
    const marker = best && candidate.path === best.path ? "  ← recommended" : "";
    const currentMark =
      options.current && candidate.path === resolve(options.current) ? "  ← current" : "";
    const state = candidate.writable ? "" : "  (read-only)";
    console.log(
      `  ${String(index + 1).padStart(2)}) ${candidate.path.padEnd(26)} ` +
        `${formatSize(candidate.freeBytes).padStart(10)} free of ${formatSize(candidate.totalBytes)}${state}${marker}${currentMark}`,
    );
  });
  console.log(`\n  ${String(ranked.length + 1).padStart(2)}) Type a different folder`);

  if (options.dryRun) {
    console.log(
      `\nWould recommend ${best?.path ?? "nothing (no writable folder)"}. Nothing was changed.`,
    );
    return;
  }

  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const answer = (await rl.question("\nChoose a number (or press Enter for the recommendation): "))
      .trim()
      .toLowerCase();
    const target = await resolveChoice(answer, ranked, best);
    if (!target) {
      console.log("Nothing selected — leaving the download folder unchanged.");
      return;
    }
    await mkdir(target, { recursive: true });
    const file = saveUserConfig({ downloadDir: target });
    console.log(`\nDownloads will be saved to ${target}`);
    console.log(`Saved in ${file}`);
  } finally {
    rl.close();
  }
}

async function resolveChoice(
  answer: string,
  ranked: readonly DiskCandidate[],
  best: DiskCandidate | undefined,
): Promise<string | undefined> {
  if (answer === "") return best?.path;
  const index = Number(answer);
  if (Number.isInteger(index) && index >= 1 && index <= ranked.length) {
    return ranked[index - 1]?.path;
  }
  if (index === ranked.length + 1) {
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const typed = (await rl.question("Folder path: ")).trim();
      return typed ? resolve(typed.replace(/^~(?=$|[\\/])/, homedir())) : undefined;
    } finally {
      rl.close();
    }
  }
  // Anything else is treated as a path the person typed directly.
  return answer ? resolve(answer.replace(/^~(?=$|[\\/])/, homedir())) : undefined;
}

/** One-line summary used by `doctor`. */
export function describeDisk(candidate: DiskCandidate): string {
  const state = candidate.freeBytes >= COMFORTABLE_FREE_BYTES ? "ok" : "low";
  return `${candidate.path} ${formatSize(candidate.freeBytes)} free (${state})`;
}


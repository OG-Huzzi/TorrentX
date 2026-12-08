import { statfs } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, parse } from "node:path";

/**
 * Where can this download actually go?
 *
 * "Not enough disk space" is the one error a person hits that they cannot fix
 * from inside TorrentX — the app just refuses and stops. This module answers
 * the question the error should have answered: *which* folder has room.
 */

export interface DiskCandidate {
  /** Folder that would hold downloads. */
  path: string;
  /** Free bytes on the filesystem that holds it. */
  freeBytes: number;
  /** Total bytes on that filesystem. */
  totalBytes: number;
  /** False when the folder exists but cannot be written to. */
  writable: boolean;
  /** Where this candidate came from, for the UI: "drive", "home", … */
  origin: string;
}

/** A download folder needs at least this much headroom to be worth offering. */
export const COMFORTABLE_FREE_BYTES = 20 * 1024 * 1024 * 1024;

/**
 * Candidate download folders for this machine.
 *
 * Windows: every mounted drive letter. Elsewhere: the home directory, /mnt and
 * /media subfolders (external drives), and /tmp. Existing folders are tried
 * first so a USB stick already mounted is offered by its real name.
 */
export function candidateRoots(
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
): Array<{ path: string; origin: string }> {
  const roots: Array<{ path: string; origin: string }> = [
    { path: join(home, "Downloads"), origin: "home" },
    { path: home, origin: "home" },
  ];

  if (platform === "win32") {
    // Probe the conventional drive letters; statfs decides which exist. The
    // folder is a named subfolder rather than the bare root, so films never
    // land next to the drive's own files.
    for (let code = 68; code <= 90; code += 1) {
      const letter = String.fromCharCode(code);
      roots.push({ path: join(`${letter}:\\`, "TorrentX"), origin: "drive" });
    }
    return roots;
  }

  for (const mount of ["/mnt", "/media", "/Volumes"]) {
    roots.push({ path: mount, origin: "mount" });
  }
  roots.push({ path: "/tmp", origin: "temp" });
  return roots;
}

/**
 * Measure each candidate. Unreadable paths are dropped rather than reported as
 * full — a drive letter that does not exist is not "no space".
 */
export async function measureDisks(
  roots: Array<{ path: string; origin: string }> = candidateRoots(),
): Promise<DiskCandidate[]> {
  const measured = await Promise.all(
    roots.map(async (root): Promise<DiskCandidate | undefined> => {
      const stats = await statfsNearest(root.path);
      if (!stats) return undefined;
      const freeBytes = Number(stats.bavail) * Number(stats.bsize);
      const totalBytes = Number(stats.blocks) * Number(stats.bsize);
      if (!Number.isFinite(freeBytes) || totalBytes <= 0) return undefined;
      return {
        path: root.path,
        freeBytes,
        totalBytes,
        writable: await canWrite(root.path),
        origin: root.origin,
      };
    }),
  );
  return measured.filter((entry): entry is DiskCandidate => entry !== undefined);
}

/**
 * statfs for a folder that may not exist yet, by walking up to the nearest
 * ancestor that does. `D:\TorrentX` is offered before it is created, and the
 * free space that matters is the drive's.
 */
async function statfsNearest(path: string): Promise<Awaited<ReturnType<typeof statfs>> | undefined> {
  let current = path;
  for (let depth = 0; depth < 8; depth += 1) {
    try {
      return await statfs(current);
    } catch {
      const parent = dirname(current);
      if (parent === current) return undefined;
      current = parent;
    }
  }
  return undefined;
}

/** Best download folder: writable, and with the most free space. */
export function bestDownloadDir(candidates: readonly DiskCandidate[]): DiskCandidate | undefined {
  const writable = candidates.filter((candidate) => candidate.writable);
  if (writable.length === 0) return undefined;
  const comfortable = writable.filter(
    (candidate) => candidate.freeBytes >= COMFORTABLE_FREE_BYTES,
  );
  const pool = comfortable.length > 0 ? comfortable : writable;
  return [...pool].sort((a, b) => b.freeBytes - a.freeBytes)[0];
}

/** Deduplicate candidates that resolve to the same filesystem. */
export function uniqueByFilesystem(candidates: readonly DiskCandidate[]): DiskCandidate[] {
  const seen = new Set<string>();
  const out: DiskCandidate[] = [];
  for (const candidate of candidates) {
    const key = `${parse(candidate.path).root}|${candidate.totalBytes}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

/**
 * Pick a download folder that can hold `requiredBytes`.
 *
 * Returns the configured folder when it has room, otherwise the roomiest
 * writable alternative — so a download can proceed instead of failing with a
 * message about a folder the user never chose.
 */
export async function chooseDownloadDir(options: {
  preferred?: string | undefined;
  requiredBytes?: number;
} = {}): Promise<{ dir: string; changed: boolean; freeBytes?: number }> {
  const required = options.requiredBytes ?? 0;
  if (options.preferred) {
    const free = await freeSpaceOf(options.preferred);
    if (free !== undefined && free >= required * 1.02) {
      return { dir: options.preferred, changed: false, freeBytes: free };
    }
  }

  const measured = uniqueByFilesystem(await measureDisks());
  const roomy = measured.filter(
    (candidate) => candidate.writable && candidate.freeBytes >= required * 1.02,
  );
  const best = bestDownloadDir(roomy.length > 0 ? roomy : measured);
  if (!best) {
    return { dir: options.preferred ?? join(homedir(), "Downloads"), changed: false };
  }
  return {
    dir: best.path,
    changed: best.path !== options.preferred,
    freeBytes: best.freeBytes,
  };
}

async function freeSpaceOf(path: string): Promise<number | undefined> {
  try {
    const stats = await statfs(path);
    const free = Number(stats.bavail) * Number(stats.bsize);
    return Number.isFinite(free) ? free : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether downloads could be written into this folder.
 *
 * Read-only on purpose: measuring disks must never create anything. The check
 * walks up to the nearest ancestor that exists and tests write access there,
 * which is what decides whether the folder can be created later. Creating a
 * *drive root* ("D:\") throws EPERM on Windows even when the drive is
 * perfectly writable, so access() is the signal, not mkdir().
 */
async function canWrite(path: string): Promise<boolean> {
  const { access, constants } = await import("node:fs/promises");
  let current = path;
  for (let depth = 0; depth < 8; depth += 1) {
    try {
      await access(current, constants.W_OK);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
  return false;
}

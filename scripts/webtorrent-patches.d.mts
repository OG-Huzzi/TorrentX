export interface WebtorrentPatchResult {
  name: string;
  file: string;
  status: "already_patched" | "patched" | "missing_target";
}

export function applyWebtorrentPatchesSync(
  libDirPath: string,
  trackerClientDirPath?: string,
  simplePeerDirPath?: string,
): WebtorrentPatchResult[];

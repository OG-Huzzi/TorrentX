import { readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Runtime patches for webtorrent 3.0.21:
 *
 * 1. Null-piece invariant guards in lib/torrent.js (`_markVerified()` releases
 *    verified pieces as null while bitfield checks can lag behind).
 * 2. Persistent `conn.on('error', ...)` handlers in lib/torrent.js and
 *    lib/peer.js so repeated uTP errors never crash the Node process.
 */
export const WEBTORRENT_PATCHES = [
  {
    name: "downloaded getter",
    file: "torrent.js",
    broken: `      } else { // "in progress" data
        const piece = this.pieces[index]
        downloaded += (piece.length - piece.missing)
      }`,
    fixed: `      } else { // "in progress" data
        const piece = this.pieces[index]
        // A null piece means _markVerified() already released it; the bitfield
        // bit can lag behind, so treat it as a fully downloaded piece.
        downloaded += piece
          ? (piece.length - piece.missing)
          : ((index === len - 1) ? this.lastPieceLength : this.pieceLength)
      }`,
  },
  {
    name: "speedRanker piece picker",
    file: "torrent.js",
    broken: `        if (!tries || self.bitfield.get(index)) return true

        let missing = self.pieces[index].missing`,
    fixed: `        if (!tries || self.bitfield.get(index)) return true

        // A null piece is already verified, same as a set bitfield bit.
        const rankedPiece = self.pieces[index]
        if (!rankedPiece) return true

        let missing = rankedPiece.missing`,
  },
  {
    name: "_request piece reservation",
    file: "torrent.js",
    broken: `    const piece = self.pieces[index]
    let reservation = isWebSeed ? piece.reserveRemaining() : piece.reserve()`,
    fixed: `    const piece = self.pieces[index]
    // A null piece is already verified, same as the bitfield check above.
    if (!piece) return false
    let reservation = isWebSeed ? piece.reserveRemaining() : piece.reserve()`,
  },
  {
    name: "hotswap request cancel",
    file: "torrent.js",
    broken: `      this.pieces[index].cancel((req.offset / Piece.BLOCK_LENGTH) | 0)`,
    fixed: `      // Nothing to cancel if the piece was verified and released.
      this.pieces[index]?.cancel((req.offset / Piece.BLOCK_LENGTH) | 0)`,
  },
  {
    name: "_drain connection error handler",
    file: "torrent.js",
    broken: `    conn.once('error', err => {
      donePending()
      peer.destroy(err)
    })`,
    fixed: `    conn.on('error', err => {
      // Persistent: uTP can emit several errors per connection (e.g.
      // ECONNRESET from _onclose); once() would leave later ones unhandled
      // and crash the process. peer.destroy() is a no-op once destroyed.
      donePending()
      peer.destroy(err)
    })`,
  },
  {
    name: "peer onConnect error handler",
    file: "peer.js",
    broken: `    conn.once('error', err => {
      this.destroy(err)
    })`,
    fixed: `    conn.on('error', err => {
      // Persistent: see the _drain patch in torrent.js.
      if (!this.destroyed) this.destroy(err)
    })`,
  },
];

function applyPatchesToMap(files) {
  const results = [];
  const modified = new Set();

  for (const { name, file, broken, fixed } of WEBTORRENT_PATCHES) {
    const source = files.get(file);
    if (source.includes(fixed)) {
      results.push({ name, file, status: "already_patched" });
      continue;
    }
    if (source.includes(broken)) {
      files.set(file, source.replace(broken, fixed));
      modified.add(file);
      results.push({ name, file, status: "patched" });
      continue;
    }
    results.push({ name, file, status: "missing_target" });
  }

  return { results, modified };
}

export async function applyWebtorrentPatches(libDir) {
  const files = new Map();
  for (const { file } of WEBTORRENT_PATCHES) {
    if (!files.has(file)) {
      files.set(file, await readFile(new URL(file, libDir), "utf8"));
    }
  }

  const { results, modified } = applyPatchesToMap(files);
  for (const file of modified) {
    await writeFile(new URL(file, libDir), files.get(file), "utf8");
  }
  return results;
}

export function applyWebtorrentPatchesSync(libDirPath) {
  const files = new Map();
  for (const { file } of WEBTORRENT_PATCHES) {
    if (!files.has(file)) {
      files.set(file, readFileSync(join(libDirPath, file), "utf8"));
    }
  }

  const { results, modified } = applyPatchesToMap(files);
  for (const file of modified) {
    writeFileSync(join(libDirPath, file), files.get(file), "utf8");
  }
  return results;
}

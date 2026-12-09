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

export const TRACKER_PATCHES = [
  {
    name: "http-tracker abort cleanup",
    file: "http-tracker.js",
    broken: `    const cleanup = () => {
      if (!controller.signal.aborted) {
        arrayRemove(this.cleanupFns, this.cleanupFns.indexOf(cleanup))
        controller.abort()
        controller = null
      }
      if (this.maybeDestroyCleanup) this.maybeDestroyCleanup()
    }

    this.cleanupFns.push(cleanup)

    let res
    let controller = abortTimeout(common.REQUEST_TIMEOUT)
    try {
      res = await fetch(parsedUrl.toString(), {
        agent,
        signal: controller.signal,
        dispatcher: agent,
        headers: {
          'user-agent': this.client._userAgent || ''
        }
      })
      if (res.body.on) res.body.on('error', cb)
    } catch (err) {
      if (err) return cb(err)
    }
    let data = new Uint8Array(await res.arrayBuffer())
    cleanup()
    if (this.destroyed) return`,
    fixed: `    const cleanup = () => {
      if (controller && !controller.signal.aborted) {
        arrayRemove(this.cleanupFns, this.cleanupFns.indexOf(cleanup))
        controller.abort()
        controller = null
      }
      if (this.maybeDestroyCleanup) this.maybeDestroyCleanup()
    }

    this.cleanupFns.push(cleanup)

    let res
    let data
    let controller = abortTimeout(common.REQUEST_TIMEOUT)
    try {
      res = await fetch(parsedUrl.toString(), {
        agent,
        signal: controller.signal,
        dispatcher: agent,
        headers: {
          'user-agent': this.client._userAgent || ''
        }
      })
      if (res.body.on) res.body.on('error', cb)
      // Read the body inside try/catch: aborting during destroy() rejects arrayBuffer().
      data = new Uint8Array(await res.arrayBuffer())
    } catch (err) {
      cleanup()
      if (this.destroyed) return
      if (err) return cb(err)
    }
    cleanup()
    if (this.destroyed) return`,
  },
];

export const SIMPLE_PEER_PATCHES = [
  {
    name: "simple-peer optional webrtc-polyfill",
    file: "lite.js",
    broken: `import { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate } from 'webrtc-polyfill'`,
    fixed: `// Load WebRTC lazily: node-datachannel's native addon may be absent when
// install lifecycle scripts were skipped (e.g. npx with ignore-scripts=true).
let RTCPeerConnection, RTCSessionDescription, RTCIceCandidate
try {
  ({ RTCPeerConnection, RTCSessionDescription, RTCIceCandidate } = await import('webrtc-polyfill'))
} catch {}`,
  },
];

function applyPatchesToMap(files, patches) {
  const results = [];
  const modified = new Set();

  for (const { name, file, broken, fixed } of patches) {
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

export async function applyWebtorrentPatches(libDir, trackerClientDir, simplePeerDir) {
  const files = new Map();
  for (const { file } of WEBTORRENT_PATCHES) {
    if (!files.has(file)) {
      files.set(file, await readFile(new URL(file, libDir), "utf8"));
    }
  }

  const { results, modified } = applyPatchesToMap(files, WEBTORRENT_PATCHES);
  for (const file of modified) {
    await writeFile(new URL(file, libDir), files.get(file), "utf8");
  }

  if (trackerClientDir) {
    const trackerFiles = new Map();
    for (const { file } of TRACKER_PATCHES) {
      if (!trackerFiles.has(file)) {
        trackerFiles.set(file, await readFile(new URL(file, trackerClientDir), "utf8"));
      }
    }
    const trackerApplied = applyPatchesToMap(trackerFiles, TRACKER_PATCHES);
    for (const file of trackerApplied.modified) {
      await writeFile(new URL(file, trackerClientDir), trackerFiles.get(file), "utf8");
    }
    results.push(...trackerApplied.results);
  }

  if (simplePeerDir) {
    const peerFiles = new Map();
    for (const { file } of SIMPLE_PEER_PATCHES) {
      if (!peerFiles.has(file)) {
        peerFiles.set(file, await readFile(new URL(file, simplePeerDir), "utf8"));
      }
    }
    const peerApplied = applyPatchesToMap(peerFiles, SIMPLE_PEER_PATCHES);
    for (const file of peerApplied.modified) {
      await writeFile(new URL(file, simplePeerDir), peerFiles.get(file), "utf8");
    }
    results.push(...peerApplied.results);
  }
  return results;
}

export function applyWebtorrentPatchesSync(libDirPath, trackerClientDirPath, simplePeerDirPath) {
  const files = new Map();
  for (const { file } of WEBTORRENT_PATCHES) {
    if (!files.has(file)) {
      files.set(file, readFileSync(join(libDirPath, file), "utf8"));
    }
  }

  const { results, modified } = applyPatchesToMap(files, WEBTORRENT_PATCHES);
  for (const file of modified) {
    writeFileSync(join(libDirPath, file), files.get(file), "utf8");
  }

  if (trackerClientDirPath) {
    const trackerFiles = new Map();
    for (const { file } of TRACKER_PATCHES) {
      if (!trackerFiles.has(file)) {
        trackerFiles.set(file, readFileSync(join(trackerClientDirPath, file), "utf8"));
      }
    }
    const trackerApplied = applyPatchesToMap(trackerFiles, TRACKER_PATCHES);
    for (const file of trackerApplied.modified) {
      writeFileSync(join(trackerClientDirPath, file), trackerFiles.get(file), "utf8");
    }
    results.push(...trackerApplied.results);
  }

  if (simplePeerDirPath) {
    const peerFiles = new Map();
    for (const { file } of SIMPLE_PEER_PATCHES) {
      if (!peerFiles.has(file)) {
        peerFiles.set(file, readFileSync(join(simplePeerDirPath, file), "utf8"));
      }
    }
    const peerApplied = applyPatchesToMap(peerFiles, SIMPLE_PEER_PATCHES);
    for (const file of peerApplied.modified) {
      writeFileSync(join(simplePeerDirPath, file), peerFiles.get(file), "utf8");
    }
    results.push(...peerApplied.results);
  }
  return results;
}

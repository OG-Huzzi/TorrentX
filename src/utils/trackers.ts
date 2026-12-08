/**
 * Curated public trackers, ordered by how likely they are to answer.
 *
 * Every entry here was probed from a consumer ISP line; the ones that returned
 * peers are first. Dead entries are not merely useless — each one costs a
 * socket and an announce timeout on the critical path before the first peer
 * arrives, which is exactly the delay a person notices.
 *
 * Deliberately absent:
 *  - every `wss://` tracker. With `utp: false` this is a plain TCP Node client
 *    with no WebRTC, so a WebSocket tracker can never yield a reachable peer.
 *  - `http://tracker.openbittorrent.com:80` (HTTP 403),
 *    `udp://tracker.tiny-vps.com:6969` (NXDOMAIN),
 *    `http://tracker.files.fm:6969`, `http://tracker.bt4g.com:2095` (timeout).
 *
 * A torrent's own announce list is concatenated by webtorrent on top of these,
 * so removing an entry never removes a source of peers that actually works.
 */
export const PUBLIC_TRACKERS = [
  // ---- UDP: fastest, and the ones that actually answer ----
  "udp://open.stealth.si:80/announce",
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://explodie.org:6969/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://open.demonii.com:1337/announce",
  "udp://tracker.moeking.me:6969/announce",
  "udp://opentracker.i2p.rocks:6969/announce",
  "udp://tracker.altrosky.nl:6969/announce",
  "udp://tracker.beeimg.com:6969/announce",
  "udp://tracker.leech.ie:1337/announce",
  "udp://tracker.sylphix.com:6969/announce",
  "udp://tracker.theoks.net:6969/announce",
  "udp://tracker2.dler.org:80/announce",
  "udp://tracker4.itzmx.com:2710/announce",
  "udp://www.torrent.eu.org:451/announce",

  // ---- HTTP/HTTPS: work through firewalls that drop UDP ----
  "http://tracker.opentrackr.org:1337/announce",
  "https://tracker.tamersunion.org:443/announce",
  "https://tracker.lilithraws.org:443/announce",
  "http://tracker1.bt.moack.co.kr:80/announce",
  "http://tracker.mywaifu.best:6969/announce",
  "https://tracker1.520.jp:443/announce",
  "https://tracker.imgoingto.icu:443/announce",
  "https://tracker.renfei.net:443/announce",
  "http://tracker.edkj.club:6969/announce",
  "https://tracker.parrotlinux.org:443/announce",
];

export function parseTrackerList(value?: string): string[] {
  if (!value) return [];
  return value
    .split(/[\r\n,]+/)
    .map((tracker) => tracker.trim())
    .filter(Boolean);
}

export function uniqueTrackers(trackers: Iterable<string>): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const tracker of trackers) {
    const normalized = tracker.trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(normalized);
  }
  return output;
}

export function configuredTrackers(): string[] {
  const override = parseTrackerList(process.env.TORRENTX_TRACKERS);
  return uniqueTrackers(override.length > 0 ? override : PUBLIC_TRACKERS);
}

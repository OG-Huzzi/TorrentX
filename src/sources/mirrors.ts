/**
 * Single source of truth for every source domain/mirror TorrentX may contact.
 *
 * Adapters import their mirror list from here and dns-warmup.ts derives its
 * DNS pre-resolution list from the same arrays — so adding or removing a
 * mirror in one place keeps both in sync (they used to drift apart).
 *
 * Verified 2026-12: every host below answered with a real payload from a
 * consumer ISP network. Dead entries that used to burn 10 s of every search
 * (yts.mx, torrentgalaxy.to, torrentgalaxy.one, torrentz2.nz, 1337x.to,
 * idope.se, rargb.to, ext.to, torlock2.com) were removed or replaced.
 */

// ---- multi-mirror sources (raced by raceMirrors) ----

// The YTS API is served from a rotating set of official mirrors. accel.li is
// the announced base URL; the others are live aliases. Any one of them gives
// the full catalogue, so racing them makes YTS effectively always available.
//
// yts.rs is deliberately excluded: it answers 200 with the same movie_count
// but ignores `sort_by`, so whichever request won the race would silently
// return the wrong films in the wrong order ("Workhorse Queen" instead of
// "Dune: Part Two"). A mirror that returns plausible-looking wrong data is
// worse than one that is down.
export const YTS_DOMAINS = [
  "movies-api.accel.li",
  "yts.gg",
  "yts.lt",
  "yts.am",
  "yts.bz",
];

export const EZTV_DOMAINS = [
  "eztvx.to",
  "eztv.re",
  "eztv1.xyz",
  "eztv.wf",
  "eztv.tf",
  "eztv.yt",
];

export const TORRENTGALAXY_DOMAINS = [
  "torrentgalaxy.one",
  "torrentgalaxy.to",
  "torrentgalaxy.mx",
  "tgx.rs",
];

export const LIMETORRENTS_DOMAINS = [
  "www.limetorrents.lol",
  "www.limetorrents.pro",
  "limetorrents.cc",
];

// SolidTorrents now redirects here, and bitsearch.to redirects to .eu.
export const BITSEARCH_DOMAINS = ["bitsearch.eu", "bitsearch.to"];

/**
 * Torrentio is a Stremio addon that aggregates ~17 indexers (YTS,
 * ThePirateBay, 1337x, RARBG, TorrentGalaxy, Rutracker, Nyaa, MagnetDL,
 * Torrent9, Rutor, EXT, …) and returns every matching torrent with a live
 * seeder count. It is addressed by IMDb id, so results are always the right
 * film. Several public mirrors exist behind the same API contract.
 */
export const TORRENTIO_HOSTS = ["torrentio.strem.fun"];

/** Stremio's open IMDb catalogue — free, key-less, ~50-400 ms per lookup. */
export const CINEMETA_HOSTS = [
  "v3-cinemeta.strem.io",
  "cinemeta-live.strem.io",
];

/** BTDigg: a search engine built directly on the BitTorrent DHT. */
export const BTDIG_HOSTS = ["btdig.com"];

/** torrents-csv: a fast JSON service over a large crawled torrent catalogue. */
export const TORRENTS_CSV_HOSTS = ["torrents-csv.com"];

// ---- single-endpoint sources (hostnames) ----

export const PIRATEBAY_HOST = "apibay.org";
export const NYAA_HOST = "nyaa.si";
export const SUBSPLEASE_HOST = "subsplease.org";
export const FITGIRL_HOST = "fitgirl-repacks.site";
export const FMHY_API_HOST = "api.fmhy.net";

/**
 * Every host worth pre-resolving at startup, ordered so the fastest JSON-API
 * sources come first (warmupDnsFast warms this prefix).
 */
export const ALL_SOURCE_HOSTS: string[] = [
  // JSON API sources (fastest, warm first)
  ...CINEMETA_HOSTS,
  ...TORRENTIO_HOSTS,
  ...YTS_DOMAINS,
  ...TORRENTS_CSV_HOSTS,
  NYAA_HOST,
  SUBSPLEASE_HOST,
  ...EZTV_DOMAINS.slice(0, 2),
  PIRATEBAY_HOST,
  ...BITSEARCH_DOMAINS,
  FITGIRL_HOST,
  FMHY_API_HOST,
  BTDIG_HOSTS[0]!,
  // HTML scraping mirrors
  ...EZTV_DOMAINS.slice(2),
  ...TORRENTGALAXY_DOMAINS,
  ...LIMETORRENTS_DOMAINS,
];

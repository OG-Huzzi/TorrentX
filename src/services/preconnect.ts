import type { TorrentXConfig } from "../types/config.js";
import { HttpClient } from "./http-client.js";
import { ALL_SOURCE_HOSTS } from "../sources/mirrors.js";

/**
 * Open TCP + TLS connections to the search sources before the first query.
 *
 * DNS warm-up only resolves names; the first search still pays a full TLS
 * handshake to every source, and to a distant host that is 300-800 ms of
 * silence before any result can appear. The app spends a few seconds on the
 * splash screen while a person types — that window is free real estate.
 *
 * The connections land in undici's keep-alive pool, which the real search then
 * reuses, so the cost is paid once and out of sight.
 *
 * Fire-and-forget: every failure is ignored, nothing here can block or throw.
 */

/** Cheap endpoints that answer fast and do not count against a source. */
const PROBE_PATHS: Record<string, string> = {
  "v3-cinemeta.strem.io": "/manifest.json",
  "cinemeta-live.strem.io": "/manifest.json",
  "torrentio.strem.fun": "/manifest.json",
  "movies-api.accel.li": "/api/v2/list_movies.json?limit=1",
  "yts.gg": "/api/v2/list_movies.json?limit=1",
  "torrents-csv.com": "/service/search?q=a&size=1",
  "apibay.org": "/q.php?q=a",
  "nyaa.si": "/?page=rss&q=a",
  "bitsearch.eu": "/api/v1/search?q=a",
  "eztvx.to": "/api/get-torrents?limit=1",
  "eztv.re": "/api/get-torrents?limit=1",
  "btdig.com": "/search?q=a",
  "fitgirl-repacks.site": "/",
  "subsplease.org": "/api/?f=latest&tz=",
  "www.limetorrents.lol": "/",
  "api.fmhy.net": "/",
};

const DEFAULT_PROBE = "/";

/**
 * Connections are warmed only when source traffic uses a direct, unproxied
 * path. Behind Tor or a proxy the warm-up would be wasted work, and with DoH
 * the DNS half is handled elsewhere.
 */
export function shouldPreconnect(
  config: Pick<TorrentXConfig, "tor" | "socks5Proxy" | "httpProxy" | "sourceProxyUrl">,
): boolean {
  return !config.tor && !config.socks5Proxy && !config.httpProxy && !config.sourceProxyUrl;
}

export interface PreconnectOptions {
  /** Hosts to warm; defaults to every known source host. */
  hosts?: readonly string[];
  /** Abort the whole warm-up (e.g. on shutdown). */
  signal?: AbortSignal;
  /** Per-host timeout; a slow host must not hold a socket forever. */
  timeoutMs?: number;
}

/**
 * Warm the connection pool. Resolves when every host has answered or timed
 * out; callers should not await it on a user-facing path.
 */
export async function preconnectSources(
  http: HttpClient,
  options: PreconnectOptions = {},
): Promise<{ warmed: string[]; failed: string[] }> {
  const hosts = options.hosts ?? ALL_SOURCE_HOSTS;
  const timeoutMs = options.timeoutMs ?? 4_000;
  const warmed: string[] = [];
  const failed: string[] = [];

  await Promise.all(
    hosts.map(async (host) => {
      if (options.signal?.aborted) return;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const signal = options.signal
        ? AbortSignal.any([options.signal, controller.signal])
        : controller.signal;
      try {
        // A tiny response body is enough: the handshake is the expensive part.
        // The deadline is enforced here as well as through the abort signal,
        // so a client that ignores the signal cannot hold the warm-up open.
        await Promise.race([
          http.text(`https://${host}${PROBE_PATHS[host] ?? DEFAULT_PROBE}`, signal),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new Error("preconnect timeout"));
            }, timeoutMs);
          }),
        ]);
        warmed.push(host);
      } catch {
        failed.push(host);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }),
  );

  return { warmed, failed };
}

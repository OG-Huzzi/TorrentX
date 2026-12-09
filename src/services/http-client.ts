import {
  Agent,
  buildConnector,
  fetch as undiciFetch,
  ProxyAgent,
  type Dispatcher,
} from "undici";
import type { TorrentXConfig } from "../types/config.js";
import { createDohLookup } from "./dns-lookup.js";
import { buildSocks5Connector } from "./proxy.js";
import { checkVpnStatus, VpnKillSwitchError } from "./vpn-kill-switch.js";

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    /** Present on 429 responses that carried a Retry-After header (capped). */
    readonly retryAfterMs?: number,
    /** The site answered with a bot-check page (e.g. Cloudflare "Just a moment..."). */
    readonly botCheck = false,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * Build the primary dispatcher (direct, DoH, SOCKS5, or HTTP CONNECT proxy)
 * and optional direct fallback dispatcher for an HttpClient instance.
 *
 * Dispatchers are instance-scoped rather than process-wide globals so that
 * multiple HttpClient instances with different proxy/Tor settings never leak
 * connection pools or fallback behavior into one another.
 */

/**
 * Bound the TCP/TLS connect timeout to a fraction of the overall source
 * timeout: a slow handshake should not consume the entire request budget,
 * but overly aggressive floors would kill slow mobile networks.
 */
function connectTimeoutMs(sourceTimeoutMs: number): number {
  return Math.min(10_000, Math.max(2_000, Math.round(sourceTimeoutMs / 2)));
}

function buildDirectAgent(config: TorrentXConfig): Agent {
  const connectOptions: Record<string, unknown> = {
    timeout: connectTimeoutMs(config.sourceTimeoutMs),
  };
  if (config.dnsResolver === "doh") {
    connectOptions["lookup"] = createDohLookup(config.dohUrl);
  }
  return new Agent({
    keepAliveTimeout: 30_000,
    keepAliveMaxTimeout: 60_000,
    connections: 64,
    pipelining: 1,
    // cast: undici's BuildOptions union demands `port`, but the connector
    // receives the port per-origin at connect time.
    connect: buildConnector(connectOptions as never),
  });
}

function buildDispatchers(config: TorrentXConfig): {
  dispatcher: Dispatcher;
  fallbackDispatcher: Dispatcher | undefined;
} {
  let dispatcher: Dispatcher;

  if (config.socks5Proxy) {
    // SOCKS5 (Tor, `ssh -D`, shadowsocks…): the proxy resolves DNS remotely,
    // which also bypasses ISP DNS hijacking.
    dispatcher = new Agent({
      connect: buildSocks5Connector(
        config.socks5Proxy,
        // The SOCKS handshake includes the proxy's own connection to the
        // destination (a whole Tor circuit), so honour the timeout floor.
        connectTimeoutMs(Math.max(config.sourceTimeoutMs, config.timeoutFloorMs ?? 0)),
      ) as never,
    });
  } else if (config.httpProxy) {
    // Standard HTTP CONNECT proxy (also Tor's HTTPTunnelPort). The proxy
    // resolves the target hostname, so local DNS hijacking is bypassed too.
    const proxyUri = /^https?:\/\//i.test(config.httpProxy)
      ? config.httpProxy
      : `http://${config.httpProxy}`;
    dispatcher = new ProxyAgent({ uri: proxyUri });
  } else {
    dispatcher = buildDirectAgent(config);
  }

  const fallback =
    (config.socks5Proxy || config.httpProxy) && config.proxyFallback !== false
      ? buildDirectAgent(config)
      : undefined;

  return { dispatcher, fallbackDispatcher: fallback };
}

/**
 * Capture globalThis.fetch at load time so production calls always use
 * undici's matching fetch (preventing cross-version Dispatcher errors on
 * Node 26+ where global fetch uses undici v8), while unit tests that stub
 * globalThis.fetch with vi.stubGlobal continue to intercept requests.
 */
const NATIVE_FETCH = globalThis.fetch;

/**
 * Connection-pooled HTTP client with keep-alive, retry with exponential
 * backoff, and per-origin connection limits for maximum throughput.
 */
export class HttpClient {
  private dispatcher: Dispatcher | undefined;
  private fallbackDispatcher: Dispatcher | undefined;

  constructor(private readonly config: TorrentXConfig) {
    const built = buildDispatchers(config);
    this.dispatcher = built.dispatcher;
    this.fallbackDispatcher = built.fallbackDispatcher;
  }

  async text(url: string, signal?: AbortSignal): Promise<string> {
    const response = await this.requestWithRetry(
      url,
      "text/html,application/xml,application/rss+xml,application/json;q=0.9,*/*;q=0.8",
      signal,
    );
    return response.text();
  }

  async json<T>(url: string, signal?: AbortSignal): Promise<T> {
    const response = await this.requestWithRetry(
      url,
      "application/json,text/plain;q=0.9,*/*;q=0.8",
      signal,
    );
    return response.json() as Promise<T>;
  }

  async buffer(
    url: string,
    options: { signal?: AbortSignal; headers?: Record<string, string> } = {},
  ): Promise<Buffer> {
    const response = await this.requestWithRetry(
      url,
      options.headers?.["accept"] ?? "*/*",
      options.signal,
      2,
      options.headers,
    );
    return Buffer.from(await response.arrayBuffer());
  }

  /**
   * Retry transient failures (network errors, 5xx) with exponential backoff.
   * Non-retryable errors (abort, most 4xx) are thrown immediately — except
   * 429 (rate limited), which is retried once honouring the Retry-After
   * header (capped at 2s) to ride out short-lived source rate limits.
   *
   * When a proxy is active and the request still fails, one final attempt is
   * made over a direct connection (sites frequently block Tor exit nodes
   * while serving ordinary connections). Disable with
   * TORRENTX_PROXY_FALLBACK=0 for strict privacy (the default with --tor).
   */
  private async requestWithRetry(
    url: string,
    accept: string,
    signal?: AbortSignal,
    maxRetries = 2,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    try {
      return await this.retryLoop(url, accept, signal, undefined, maxRetries, extraHeaders);
    } catch (error) {
      const cancelled = error instanceof DOMException && error.name === "AbortError";
      if (!cancelled && this.fallbackDispatcher) {
        return this.retryLoop(url, accept, signal, this.fallbackDispatcher, 0, extraHeaders);
      }
      throw error;
    }
  }

  private async retryLoop(
    url: string,
    accept: string,
    signal: AbortSignal | undefined,
    dispatcher: Dispatcher | undefined,
    maxRetries: number,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
        return await this.request(url, accept, signal, dispatcher, extraHeaders);
      } catch (err) {
        lastError = err;
        // Don't retry aborts, VPN kill-switch blocks, or client errors (4xx)
        if (err instanceof VpnKillSwitchError) throw err;
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        if (err instanceof HttpError && err.status >= 400 && err.status < 500) {
          if (err.status !== 429 || attempt >= maxRetries) throw err;
          await sleep(err.retryAfterMs ?? 1_000, signal);
          continue;
        }
        if (attempt < maxRetries) {
          // Exponential backoff with jitter: ~150-260ms, ~375-650ms
          const delay = 150 * Math.pow(2.5, attempt) * (1 + Math.random() * 0.5);
          await sleep(delay, signal);
        }
      }
    }
    throw lastError;
  }

  private async request(
    url: string,
    accept: string,
    signal?: AbortSignal,
    dispatcher?: Dispatcher,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    if (this.config.vpnInterface) {
      const vpn = checkVpnStatus(this.config.vpnInterface);
      if (!vpn.up) {
        throw new VpnKillSwitchError(`VPN kill switch active: ${vpn.reason ?? "VPN is down"}`);
      }
    }
    const activeDispatcher = dispatcher ?? this.dispatcher;
    const activeFetch =
      globalThis.fetch !== NATIVE_FETCH
        ? globalThis.fetch
        : (undiciFetch as unknown as typeof globalThis.fetch);
    const response = await activeFetch(this.requestUrl(url), {
      headers: {
        accept,
        "user-agent": this.config.userAgent,
        "accept-language": "en-US,en;q=0.9",
        "accept-encoding": "gzip, deflate, br",
        "cache-control": "no-cache",
        ...extraHeaders,
      },
      redirect: "follow",
      ...(signal ? { signal } : {}),
      ...(activeDispatcher ? { dispatcher: activeDispatcher } : {}),
    });

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = parseRetryAfterSeconds(response.headers.get("retry-after"));
        throw new HttpError(
          `HTTP 429${retryAfter !== undefined ? ` (retry after ${retryAfter}s)` : ""}`,
          response.status,
          url,
          retryAfter !== undefined ? Math.min(retryAfter * 1_000, 2_000) : undefined,
        );
      }
      // Cloudflare marks interactive challenges with cf-mitigated: a site
      // that only serves those to scripted clients is not "down".
      const botCheck = response.headers.get("cf-mitigated") === "challenge";
      throw new HttpError(
        `HTTP ${response.status}${botCheck ? " (bot check)" : ""}`,
        response.status,
        url,
        undefined,
        botCheck,
      );
    }
    return response;
  }

  private requestUrl(url: string): string {
    const proxy = this.config.sourceProxyUrl?.trim();
    if (!proxy) return url;

    if (proxy.includes("{url}")) {
      return proxy.replaceAll("{url}", encodeURIComponent(url));
    }

    const proxyUrl = new URL(proxy);
    proxyUrl.searchParams.set("url", url);
    return proxyUrl.toString();
  }

  /** Close pooled sockets on shutdown. Safe to call multiple times. */
  async destroy(): Promise<void> {
    const dispatchers = [this.dispatcher, this.fallbackDispatcher];
    this.dispatcher = undefined;
    this.fallbackDispatcher = undefined;
    for (const dispatcher of dispatchers) {
      if (dispatcher) await dispatcher.close().catch(() => undefined);
    }
  }
}

function parseRetryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined;
  const parsed = Number(header);
  if (Number.isFinite(parsed) && parsed >= 0) return Math.ceil(parsed);
  return undefined;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

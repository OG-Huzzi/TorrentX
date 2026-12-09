import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { SearchEngine } from "../core/search-engine.js";
import type { CinemetaClient, CatalogTitle } from "../sources/cinemeta.js";
import {
  buildTorznabPlan,
  clampTorznabLimit,
  formatTorznabCaps,
  formatTorznabError,
  formatTorznabResults,
  normalizeImdbId,
  parsePositiveInt,
  type TorznabQueryParams,
} from "../services/torznab.js";

export interface ServeCliOptions {
  port?: string | number;
  host?: string;
  apiKey?: string;
  tor?: boolean;
  vpn?: boolean;
  vpnInterface?: string;
}

export interface TorznabServerDeps {
  engine: Pick<SearchEngine, "search">;
  cinemeta?: Pick<CinemetaClient, "getTitle">;
  host?: string;
  port?: number;
  apiKey?: string;
}

export interface RunningTorznabServer {
  server: Server;
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 9696;

function sendXml(res: ServerResponse, status: number, body: string): void {
  if (res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/xml; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function isAuthorized(req: IncomingMessage, url: URL, expectedKey?: string): boolean {
  if (!expectedKey) return true;
  const queryKey = url.searchParams.get("apikey");
  const headerKey = req.headers["x-api-key"];
  const provided = queryKey ?? (typeof headerKey === "string" ? headerKey : undefined);
  return provided === expectedKey;
}

async function resolveImdbTitle(
  cinemeta: Pick<CinemetaClient, "getTitle"> | undefined,
  imdbId: string | undefined,
  t: TorznabQueryParams["t"],
  signal: AbortSignal,
): Promise<CatalogTitle | undefined> {
  if (!cinemeta || !imdbId) return undefined;
  const primaryType: "movie" | "series" = t === "tvsearch" ? "series" : "movie";
  const primary = await cinemeta.getTitle(imdbId, primaryType, signal).catch(() => undefined);
  if (primary || t !== "search") return primary;
  return cinemeta.getTitle(imdbId, "series", signal).catch(() => undefined);
}

function parseTorznabParams(url: URL): TorznabQueryParams | { errorCode: number; message: string } {
  const rawT = (url.searchParams.get("t") ?? "caps").trim().toLowerCase();
  if (rawT !== "caps" && rawT !== "search" && rawT !== "movie" && rawT !== "tvsearch") {
    return { errorCode: 202, message: `Unsupported Torznab function: ${rawT}` };
  }
  const q = url.searchParams.get("q") ?? undefined;
  const cat = url.searchParams.get("cat") ?? undefined;
  const imdbId = normalizeImdbId(url.searchParams.get("imdbid") ?? undefined);
  const season = url.searchParams.get("season") ?? undefined;
  const ep = url.searchParams.get("ep") ?? undefined;
  const limit = clampTorznabLimit(url.searchParams.get("limit"));
  const offset = parsePositiveInt(url.searchParams.get("offset"), 0);

  return {
    t: rawT,
    ...(q !== undefined ? { q } : {}),
    ...(cat !== undefined ? { cat } : {}),
    ...(imdbId !== undefined ? { imdbId } : {}),
    ...(season !== undefined ? { season } : {}),
    ...(ep !== undefined ? { ep } : {}),
    limit,
    offset,
  };
}

/**
 * Start the Torznab XML HTTP server used by Prowlarr, Sonarr, and Radarr.
 */
export async function startTorznabServer(
  deps: TorznabServerDeps,
): Promise<RunningTorznabServer> {
  const host = deps.host?.trim() || DEFAULT_HOST;
  const port = deps.port ?? DEFAULT_PORT;
  const apiKey = deps.apiKey?.trim() || undefined;

  const server = createServer(async (req, res) => {
    const requestUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? `${host}:${port}`}`);

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendXml(res, 405, formatTorznabError(202, "Method not allowed"));
      return;
    }

    if (requestUrl.pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "torrentx-torznab" });
      return;
    }

    if (requestUrl.pathname !== "/" && requestUrl.pathname !== "/api") {
      sendXml(res, 404, formatTorznabError(202, "Endpoint not found"));
      return;
    }

    if (!isAuthorized(req, requestUrl, apiKey)) {
      sendXml(res, 401, formatTorznabError(100, "Incorrect API key"));
      return;
    }

    const parsed = parseTorznabParams(requestUrl);
    if ("errorCode" in parsed) {
      sendXml(res, 200, formatTorznabError(parsed.errorCode, parsed.message));
      return;
    }

    if (parsed.t === "caps") {
      sendXml(res, 200, formatTorznabCaps());
      return;
    }

    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", onClose);

    try {
      const resolvedTitle = await resolveImdbTitle(
        deps.cinemeta,
        parsed.imdbId,
        parsed.t,
        controller.signal,
      );
      const plan = buildTorznabPlan(parsed, resolvedTitle);

      const report = await deps.engine.search(plan.query, {
        limit: Math.min(100, Math.max(parsed.limit + parsed.offset, 50)),
        ...(plan.mediaType ? { mediaType: plan.mediaType } : {}),
        ...(plan.canonical ? { canonical: plan.canonical } : {}),
        ...(plan.isConnectionTest ? { top: "popular" as const } : {}),
        enrich: false,
        signal: controller.signal,
      });

      if (!controller.signal.aborted) {
        sendXml(
          res,
          200,
          formatTorznabResults(report.results, {
            offset: parsed.offset,
            limit: parsed.limit,
          }),
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error);
        sendXml(res, 200, formatTorznabError(900, message));
      }
    } finally {
      res.off("close", onClose);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off("listening", onListen);
      reject(err);
    };
    const onListen = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListen);
    server.listen(port, host);
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : port;
  const displayHost = host.includes(":") ? `[${host}]` : host;
  const url = `http://${displayHost}:${actualPort}`;

  const close = () =>
    new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

  return { server, host, port: actualPort, url, close };
}

/**
 * CLI entry point for `torrentx serve`. Keeps the server alive until
 * SIGINT or SIGTERM so `cli.ts` does not invoke `shutdown()` early.
 */
export async function executeServe(
  deps: { engine: SearchEngine; cinemeta: CinemetaClient },
  opts: ServeCliOptions,
): Promise<void> {
  const parsedPort =
    typeof opts.port === "number"
      ? opts.port
      : opts.port
        ? Number.parseInt(opts.port, 10)
        : DEFAULT_PORT;

  if (!Number.isFinite(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
    throw new Error(`invalid port: ${String(opts.port)}`);
  }

  const running = await startTorznabServer({
    engine: deps.engine,
    cinemeta: deps.cinemeta,
    ...(opts.host ? { host: opts.host } : {}),
    port: parsedPort,
    ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
  });

  process.stderr.write(`torrentx: Torznab server listening on ${running.url}\n`);
  process.stderr.write(`torrentx: Generic Torznab URL for Prowlarr/Sonarr/Radarr: ${running.url}/api\n`);
  if (opts.apiKey) {
    process.stderr.write("torrentx: API key authentication enabled\n");
  }
  process.stderr.write("torrentx: Press Ctrl+C to stop.\n");

  await new Promise<void>((resolve) => {
    const stop = () => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      void running.close().finally(resolve);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}

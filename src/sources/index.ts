import type { TorrentXConfig } from "../types/config.js";
import type { SourceAdapter } from "../types/search.js";
import { HttpClient } from "../services/http-client.js";
import { BitsearchAdapter } from "./bitsearch.js";
import { BtdigAdapter } from "./btdig.js";
import { EztvAdapter } from "./eztv.js";
import { FitGirlAdapter } from "./fitgirl.js";
import { FmhyAdapter } from "./fmhy.js";
import { LimeTorrentsAdapter } from "./limetorrents.js";
import { NyaaAdapter } from "./nyaa.js";
import { PirateBayAdapter } from "./piratebay.js";
import { SubsPleaseAdapter } from "./subsplease.js";
import { TorrentioAdapter } from "./torrentio.js";
import { TorrentsCsvAdapter } from "./torrents-csv.js";
import { TorrentGalaxyAdapter } from "./torrentgalaxy.js";
import { YtsAdapter } from "./yts.js";

/**
 * The default source set.
 *
 * Order matters only as a tie-breaker: the search engine runs them
 * concurrently up to `maxConcurrency` and schedules in priority order, so the
 * adapters listed first get their sockets opened first. Torrentio and YTS come
 * first because they answer with live seeder counts and cover the widest
 * catalogue of mainstream films.
 */
export function createDefaultSources(config: TorrentXConfig): SourceAdapter[] {
  const http = new HttpClient(config);
  return [
    new TorrentioAdapter(http),
    new YtsAdapter(http),
    new TorrentsCsvAdapter(http),
    new PirateBayAdapter(http),
    new BitsearchAdapter(http),
    new BtdigAdapter(http),
    new EztvAdapter(http),
    new NyaaAdapter(http),
    new SubsPleaseAdapter(http),
    new LimeTorrentsAdapter(http),
    new FitGirlAdapter(http),
    new FmhyAdapter(http),
  ];
}

export {
  BitsearchAdapter,
  BtdigAdapter,
  EztvAdapter,
  FitGirlAdapter,
  FmhyAdapter,
  LimeTorrentsAdapter,
  NyaaAdapter,
  PirateBayAdapter,
  SubsPleaseAdapter,
  TorrentioAdapter,
  TorrentsCsvAdapter,
  TorrentGalaxyAdapter,
  YtsAdapter,
};

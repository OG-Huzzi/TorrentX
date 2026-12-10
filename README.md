# TorrentX

**Find any film or show, in your terminal, in three keystrokes.**

Type a name. Pick the film. Pick a copy. It downloads. That's the whole app.

---

## Install

Requires **Node.js 22+** (except Homebrew, which installs Node automatically).

**Instant run (`npx`) — zero setup:**

```bash
npx torrentx
```

**Global install (`npm`):**

```bash
npm install -g torrentx
torrentx
```

**Homebrew (macOS / Linux):**

```bash
brew tap TheOGHuzzi/torrentx https://github.com/TheOGHuzzi/TorrentX
brew install torrentx
```

**Termux (Android):**

```bash
pkg install nodejs-lts
npm install -g torrentx
torrentx --mobile
```

**From source (`git`):**

```bash
git clone https://github.com/TheOGHuzzi/TorrentX.git
cd TorrentX
npm install
npm run build
npm link
```

Run `torrentx` (or `npx torrentx`) to open the search bar. Press `?` at any time for keys (`d` downloads inside TorrentX, `o` opens in an external torrent client like qBittorrent, `Ctrl+D` opens Downloads from anywhere).

---

![TorrentX demo](assets/torrentx-demo.gif)

![TorrentX release picker](assets/shot-hero.png)

Under that simplicity is a meta-search that asks **thirteen indexes at once**, resolves what you typed to the exact film using IMDb-backed metadata, filters out the junk (Windows activators, CAM rips, 900 KB "movies"), and ranks what is left by whether it will *actually download right now*.

```
┌ TORRENTX  /  Dune (2021) ────────────────────────────────────────────┐
│  ❯ dune                                                              │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ Dune (2021)                                       100 releases   │ │
│ │ ❯  ★  BEST    4K  ·  6.9 GB  ·  541 seeds  ·  LIME   sharpest    │ │
│ │    ✓  GOOD    1080p  ·  2.8 GB  ·  1748 seeds  ·  LIME  seeded   │ │
│ │    ↓  SMALL   1080p  ·  501 MB  ·  21 seeds  ·  T-IO   smallest  │ │
│ │    ≡  ALL     see all 100 releases                               │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ ↑↓ choose   enter download   esc back   ? keys                        │
└──────────────────────────────────────────────────────────────────────┘
```

---

## The easy path

1. **Type a film or show name** and press Enter.
2. **Pick the right title.** TorrentX shows the matches with year, rating and genre, so "dune" becomes *Dune (2021)* and not the 1984 one or a Windows activator.
3. **Pick a copy.** Three plain choices, each with its size and live seeder count:
   * **★ BEST** — the sharpest copy that is alive and a sensible size (4K when it fits, otherwise the best 1080p).
   * **✓ GOOD** — the copy with the most seeders, so it starts instantly.
   * **↓ SMALL** — the smallest complete copy with a live swarm.

   Press Enter and the download starts. Everything else is behind **ALL**.

For a TV show the same screen becomes **one row per season** — `Season 1`, `Season 2`… — each already holding the release worth downloading, plus `All seasons` when a complete pack exists. A nine-season show is nine rows, not a wall of episodes. Rows that are really a single episode wearing a season's name are marked `⚠ may be one episode`, and `ALL` always shows every release including individual episodes.

### Or just browse

Press Enter on an empty search box. You get **Popular** — the all-time best releases, one row per film (not four rows for four qualities of the same film), with films, TV and anime mixed evenly rather than one index taking the whole page. Press `t` to cycle **Popular → This week → New today**.

### Then watch it

Press `w` for your downloads, pick one and press **Enter** — TorrentX plays the film in your default player, or opens its folder if there is no video inside. Press **`s`** and it fetches subtitles and drops them beside the film with the name every player looks for (`<film>.en.srt`), so a Korean or Hindi release is watchable without leaving the terminal. That's the whole loop: type a name, pick a copy, press Enter, press Enter again.

No magnets to copy, no sites to visit, no fake download buttons.

It works in a narrow window too: below 76 columns the layout drops the sidebar and uses two-line rows, and every panel is clamped to the width it is given rather than trusting the terminal to be wide enough.

---

## What makes it work

### It knows what you meant

A raw torrent search for "the office" returns Kaspersky activators and Microsoft Office installers. TorrentX first resolves your text against an IMDb-backed catalogue ([Cinemeta](https://v3-cinemeta.strem.io)) to a single canonical work — *The Office (2005), series, tt0386676* — and only then searches. Exact-title matches beat near-misses, ties are broken by real popularity, and results that don't match the resolved title are demoted or dropped.

Once the work is known, the sources search for its **exact canonical name**, so a misspelling or a media word in the query cannot derail the search. And a media word only counts as a command when it leads the query — `anime frieren` is a command, while `Squid Game`, `Game of Thrones` and `Movie 43` are titles. (Getting that wrong once turned "Squid Game" into a search for the game "squid".)

### It asks the indexes that actually have the film

| Source | What it adds |
|---|---|
| **Torrentio** | One request fans out to ~17 indexers (YTS, ThePirateBay, 1337x, RARBG, TorrentGalaxy, Rutracker, Nyaa, MagnetDL, Torrent9, Rutor, EXT, …) and returns every match **with a live seeder count**. This is the single biggest reason results now download. |
| **YTS** | Compact, high-quality film releases (six racing mirrors). |
| **Torrents CSV** | A fast JSON index of a large crawled catalogue, swarm counts included. |
| **The Pirate Bay** | The broadest general index. |
| **Bitsearch** | General index, JSON API. |
| **BTDigg** | Searches the BitTorrent **DHT** itself — this is how an obscure, delisted or old film still shows up at all. |
| **EZTV** | TV, looked up by IMDb id so a whole series comes back rather than the newest 100 episodes of everything. |
| **Nyaa / SubsPlease** | Anime. |
| **LimeTorrents** | General index. |
| **FitGirl** | Games (only queried for game searches). |
| **FMHY** | Curated streaming/direct-download pages when every torrent is dead. |

Run `torrentx sources` for the live list.

**Sources that cannot serve the media type you are looking for are not queried at all.** A film search does not wait three seconds for a game-repack blog. That single rule cut warm search time from ~4 s to ~1 s.

### It ranks by "will this download", not by "did it match a word"

Scoring blends live seeder count, seeder velocity, source reliability, release-group trust, freshness, size plausibility, and **relevance to the work you asked for**. Cinema recordings (CAM/TS/SCR) score below every real release. Files under 50 MB are treated as junk. A release stating a different year than the resolved film is demoted. A torrent confirmed by several independent indexes gets a consensus boost.

### It is fast before you finish typing

On launch TorrentX pre-resolves every source domain and **opens the TCP/TLS connections** while you are still deciding what to watch. Those connections sit in the keep-alive pool, so the first search reuses them instead of paying a handshake per source. Measured on a consumer line: **first search 3.2 s → 0.8 s**.

### It is safe to hand to anyone

Adult releases and deceptive titles (survey scams, executables disguised as video) are **hidden by default**, so a search for a family film returns the family film. The filter is a denylist of explicit markers — it never blocks a real movie title. Turn it off with `TORRENTX_BLOCK_ADULT=0` or `"blockAdult": false`.

### It fails loudly and rarely

Every source is raced against its mirrors, has an adaptive timeout learned from its own history, and is deprioritised when it keeps failing. If one index is down the search carries on and the footer says which one. If the metadata catalogue itself goes down, it is skipped for a minute rather than adding its timeout to every search. `torrentx doctor` prints exactly what TorrentX sees on your machine.

---

## Downloads

Press `w` for the downloads panel.

* **Live metrics** — progress bars, download/upload speed, ETA, peer count.
* **Watch it** — `Enter` plays the finished film in your default player, or `o` opens its folder.
* **Subtitles** — `s` finds subtitles and saves them beside the film, ready for the player.
* **It retries itself** — reported seeder counts lie, so if a copy turns out to be dead TorrentX starts the next-best copy automatically and says so. No staring at `0 B/s`.
* **It finds room** — if the download folder is too small, downloads move to a disk that has space instead of failing.
* **Lifecycle** — `p` pause/resume, `x` cancel, `t` toggle seeding.
* **Persistence** — state is written to disk; quit mid-transfer and TorrentX resumes exactly where it left off, and opens straight on the downloads panel so you can see it. A record whose folder has been deleted is marked failed rather than silently re-downloaded.
* **Queueing** — `TORRENTX_MAX_PARALLEL_DOWNLOADS` (1–16, default 3) caps concurrent transfers; the rest wait and start automatically.
* **Auto-seeding** — completed downloads seed by default so the next person can find them. Opt out per item with `p` in the Seeding tab.

Downloads are not rate-capped. TorrentX uses DHT, local peer discovery, peer exchange, tracker discovery, rarest-piece selection and a 350-peer budget, and switches to sequential piece order past 90 % so the last few pieces do not crawl at one peer's pace.

```powershell
$env:TORRENTX_MAX_CONNS = "400"      # 55-1200, default 350
$env:TORRENTX_MAX_WEB_CONNS = "32"   # 1-96
$env:TORRENTX_DOWNLOAD_STRATEGY = "rarest"  # or "sequential"
$env:TORRENTX_TRACKERS = "udp://...,udp://..."
$env:TORRENTX_STALL_TIMEOUT_MS = "900000"
```

---

## Command line

Every guided action has a one-shot equivalent:

```bash
# Non-interactive search
torrentx search "dune"
torrentx movie "dune part two" --quality 1080p --min-seeds 50
torrentx tv "the office"
torrentx anime "frieren"
torrentx game "elden ring"

# Browse the best releases without searching
torrentx top
torrentx top today --type movie      # aliases: new, 24h
torrentx top week --type anime       # alias: 7d
torrentx top best --json             # aliases: popular, all

# Act on the most recent results
torrentx magnet 2
torrentx open 2
torrentx export 2 magnet.txt

# Downloads
torrentx downloads
torrentx dl --json

# Route any command through the built-in Tor connection
torrentx search "dune" --tor

# Lock downloads & searches to your VPN interface (fail-closed kill switch)
torrentx --vpn
torrentx --vpn --vpn-interface tun0

# Torznab indexer server for Prowlarr, Sonarr, and Radarr (*arr stack)
torrentx serve
torrentx serve --port 9696 --host 0.0.0.0 --api-key mysecretkey

# Subtitles (no API key needed)
torrentx subs "parasite"
torrentx subs "oldboy" --language es --out oldboy.es.srt

# Choose where downloads are saved (fixes "not enough disk space")
torrentx setup

# Check that TorrentX can run on this machine
torrentx doctor
```

`--json` on any search emits the full machine-readable report, including the resolved canonical title and per-source timings.

---

## Configuration

Every environment variable has a config-file equivalent. TorrentX looks for (first match wins):

* `torrentx.json` or `.torrentxrc` in the directory you launch from
* `~/.config/torrentx/config.json`

```json
{
  "sourceTimeoutMs": 10000,
  "maxConcurrency": 12,
  "downloadDir": "D:\\Downloads",
  "dns": "doh",
  "tor": true,
  "blockAdult": true
}
```

Precedence: built-in defaults < config file < environment variables. Unknown keys and malformed values are ignored rather than crashing.

### Metadata enrichment (optional)

TorrentX already enriches results from the key-less Cinemeta catalogue. To add TMDB/OMDB posters and overviews as well:

```powershell
$env:TMDB_API_KEY = "your-tmdb-key"
$env:OMDB_API_KEY = "your-omdb-key"
```

Free keys: [themoviedb.org](https://www.themoviedb.org/settings/api), [omdbapi.com](https://www.omdbapi.com/apikey.aspx).

### Source plugins

The `plugins` array adds your own search sources. Plugins are ordinary code, so they are only loaded from your user config (`~/.config/torrentx/config.json`); a `plugins` entry in a `torrentx.json` in the current directory is ignored with a warning. Relative paths resolve against the config file's folder:

```json
{ "plugins": ["./my-tracker-source.js"] }
```

Each module must export a `SourceAdapter` (as `default`, `source`, or a `createSource()` factory) with `id`, `name`, `reliability`, `mediaTypes`, and a `search()` method — see `src/types/search.ts`.

---

## When sites are blocked

TorrentX tells you *why* a source failed: `timeout`, `blocked`, `limited`, `changed`, `unreachable`, or `bot check`. A timeout across every mirror usually means the network is blocking that site, not that the parser broke.

#### DNS hijacking (most common) — enable DNS-over-HTTPS

Some ISPs poison DNS so blocked domains all resolve to one sinkhole. `nslookup thepiratebay.org` returning the same odd IP as other blocked sites is the tell.

```bash
# Linux / macOS
TORRENTX_DNS=doh npx torrentx

# PowerShell
$env:TORRENTX_DNS = "doh"
npx torrentx
```

Or set `"dns": "doh"` in the config file. `"doh:https://dns.google/resolve"` selects a custom provider. This only changes how site names are resolved.

#### Built-in Tor

```bash
npx torrentx --tor                 # interactive, over Tor
npx torrentx search "dune" --tor   # one-off search, over Tor
```

TorrentX finds a Tor client on your machine (from `PATH`, a **Tor Browser** install, or `TORRENTX_TOR_BINARY`), starts it on its own SOCKS port, waits for bootstrap, and routes all source and metadata requests through it. DNS is resolved inside Tor. Downloads stay direct peer-to-peer.

Add `"tor": true` to your config to always start with Tor; `TORRENTX_TOR=0` skips it for a single run.

If you don't have Tor: install [Tor Browser](https://www.torproject.org/download/) (any OS), or `apt/dnf/brew install tor`, or `pkg install tor` on Termux — then run `torrentx doctor` to confirm it is found.

#### IP blocks, TLS interference, and censorship — use a proxy

```bash
# Tor, if you installed the daemon
TORRENTX_SOCKS5_PROXY=socks5h://127.0.0.1:9050 npx torrentx

# Any SSH tunnel
ssh -D 1080 user@your-vps        # then, in another terminal:
TORRENTX_SOCKS5_PROXY=socks5h://127.0.0.1:1080 npx torrentx

# A standard HTTP CONNECT proxy (including Tor's HTTPTunnelPort)
TORRENTX_HTTP_PROXY=http://127.0.0.1:8118 npx torrentx
```

The standard `ALL_PROXY` / `HTTPS_PROXY` variables are honoured too. `socks5h://` resolves names at the proxy, so your ISP resolver never sees them. Only search/metadata traffic goes through the proxy; downloads stay peer-to-peer.

As a last resort, `TORRENTX_SOURCE_PROXY` routes requests through a web-based fetch proxy (there is no built-in proxy, so searches are never sent to a third party by default):

```powershell
$env:TORRENTX_SOURCE_PROXY = "https://proxy.example/fetch?target={url}"
```

---

## Troubleshooting

### "No working copies found"

The film resolved, but no source returned a downloadable release with a usable swarm. Try the **ALL** row to see everything found, or search the original-language title. Very new or very obscure releases genuinely may not exist yet.

### Disk space errors (`ENOSPC`, downloads stuck at 0 B/s)

The one failure a person cannot fix from inside the app is a full drive — so TorrentX fixes it for you. If the download folder cannot hold the file, it **moves to a disk that can** and says so. To choose deliberately:

```bash
torrentx setup            # lists every disk with its free space
torrentx setup --yes      # accept the roomiest one
torrentx setup --dir "D:\Films"
```

The choice is saved to `~/.config/torrentx/config.json`. `torrentx doctor` shows the free space on your download folder and points at `torrentx setup` when it is low.

You can also set it per-run:

```powershell
$env:TORRENTX_DOWNLOAD_DIR = "D:\Downloads"
npx torrentx
```

```bash
export TORRENTX_DOWNLOAD_DIR="/path/to/downloads"
```

### A source is always failing

Run `torrentx doctor`. If it reports the site as blocked, use Tor or a proxy (above). TorrentX keeps working with the sources that do answer, and after a few failures it stops scheduling a dead source early in the search.

---

### *arr stack integration (Prowlarr, Sonarr, Radarr)

TorrentX includes a built-in **Torznab XML API server** so you can plug its 13-index meta-search directly into **Prowlarr**, **Sonarr**, or **Radarr**:

```bash
torrentx serve --port 9696 --api-key your-secret-key
```

Then in Prowlarr / Sonarr / Radarr → **Indexers → Add Indexer → Generic Torznab**:

* **URL**: `http://127.0.0.1:9696`
* **API Path**: `/api`
* **API Key**: `your-secret-key` (omit if you started `torrentx serve` without `--api-key`)

Supports `?t=caps`, `?t=search`, `?t=movie` (with `imdbid` resolution), `?t=tvsearch` (with `season`, `ep`, and `imdbid`), and empty-query indexer tests. Pass `--vpn` or `--tor` to `torrentx serve` to protect server traffic too.

### VPN kill switch

Use `--vpn` (or `"vpnInterface": "auto"` / `$env:TORRENTX_VPN_INTERFACE="tun0"`) to bind TorrentX to your active VPN interface. If the VPN drops mid-session, searches fail closed and active downloads pause automatically instead of leaking over your regular connection.

---

## Contributing

```bash
npm install
npm run dev          # run from source
npm run build        # compile dist/
```

---

## Privacy

Your files stay on your disk, and nothing routes through a central server.

| Traffic | What is visible |
|---|---|
| **Searches & metadata** (Tor mode) | Only that Tor is in use. Queries, the sites you search, and results stay inside the Tor network. |
| **DNS lookups** (`dns: "doh"`) | Nothing — names are resolved over HTTPS, so a hijacking ISP resolver never sees them. |
| **Torrent downloads** | Visible as peer-to-peer traffic. Tracker announces and DHT queries carry the infohash, which identifies the content. Downloads are intentionally **not** routed through Tor (BitTorrent over Tor degrades the whole network); use a device-wide VPN if your ISP must not see what you download. |

Tor mode is strict by default: every source request stays inside Tor, and sites that block Tor exit nodes simply fail. Set `TORRENTX_PROXY_FALLBACK=1` (or `"proxyFallback": true`) to retry failed requests over a **direct** connection — for those sites only, your provider then sees that a connection happened (destination and name, not the response contents). `torrentx doctor` prints which mode you are in.

TorrentX skips its startup DNS warm-up whenever Tor, a proxy, or DoH is configured, so source domains are never sent to your system resolver in those modes.

Once a download finishes it keeps seeding by default. If you'd rather not, open the Seeding tab, press `p` to pause or stop any item, and press it again to pick it back up.

---

## License

MIT

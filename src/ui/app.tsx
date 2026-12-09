import { Box, useApp, useInput, useStdout } from "ink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SearchEngine } from "../core/search-engine.js";
import type { DownloadManager } from "../services/download-manager.js";
import { MagnetActions } from "../services/magnet-actions.js";
import { pickReleaseTiers } from "../services/release-tiers.js";
import { pickSeasonChoices } from "../services/season-choices.js";
import { ResultStore } from "../services/result-store.js";
import type { CatalogTitle } from "../sources/cinemeta.js";
import type {
  CanonicalChoice,
  SearchOptions,
  SearchProgress,
  SearchResult,
  TopPeriod,
} from "../types/search.js";
import { truncate } from "../utils/text.js";
import { DetailView } from "./detail-view.js";
import { DownloadsPanel } from "./downloads-panel.js";
import { HelpView } from "./help-view.js";
import { ReleasePicker, SeasonPicker, TitlePicker } from "./movie-mode.js";
import { ResultsPanel, SourceStatus } from "./results-panel.js";
import { Shell, SplashView, CATEGORIES, Footer, SearchBar, Sidebar, type Screen } from "./shell.js";
import type { VpnStatus } from "../services/vpn-kill-switch.js";
import { nextTopPeriod, TOP_DESCRIPTION, TOP_LABEL } from "./top-labels.js";
import { nextResultSort, sortResults, wrapIndex, type ResultSort } from "./tui-utils.js";

interface AppProps {
  engine: SearchEngine;
  options: SearchOptions & { mobile?: boolean };
  downloadManager?: DownloadManager;
  initialTorrentOrMagnet?: string | undefined;
}

type Action = "copy" | "open" | "export";

/** What the current search should look for, including a chosen title. */
interface SearchSpec {
  query: string;
  canonical?: CanonicalChoice;
}

export function TorrentXApp({ engine, options, downloadManager, initialTorrentOrMagnet }: AppProps) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [size, setSize] = useState({
    columns: stdout?.columns ?? 100,
    rows: stdout?.rows ?? 28,
  });
  /**
   * Where the app opens.
   *
   * If downloads were left running, open the downloads panel: someone who
   * relaunches mid-transfer wants to see progress, not a search box. The splash
   * cannot offer a `w` shortcut because the search field there is capturing
   * every key.
   */
  const [screen, setScreen] = useState<Screen>(() => {
    if (!downloadManager) return "splash";
    const active = downloadManager
      .getDownloads()
      .some((item) => item.status === "downloading" || item.status === "queued");
    return active ? "downloads" : "splash";
  });
  const [draft, setDraft] = useState("");
  const [activeQuery, setActiveQuery] = useState<string | null>(null);
  // Browse mode: null until the user asks for it (Enter on an empty search
  // box). Launching does not fire a search nobody asked for — the connection
  // warm-up already covers the latency when they do ask.
  const [topPeriod, setTopPeriod] = useState<TopPeriod | null>(null);
  const [editing, setEditing] = useState(false);
  const [categoryIndex, setCategoryIndex] = useState(() => {
    const index = CATEGORIES.findIndex((item) => item.mediaType === options.mediaType);
    return Math.max(0, index);
  });
  const [sidebarFocused, setSidebarFocused] = useState(false);
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<ResultSort>("rank");
  const [showHelp, setShowHelp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [searchVersion, setSearchVersion] = useState(0);
  const [downloadCount, setDownloadCount] = useState(0);
  const [searchSpec, setSearchSpec] = useState<SearchSpec | null>(null);
  const [vpnStatus, setVpnStatus] = useState<VpnStatus | undefined>(() =>
    downloadManager?.getVpnStatus(),
  );
  const returnScreenRef = useRef<Screen>("splash");
  const screenRef = useRef<Screen>(screen);
  screenRef.current = screen;

  const openDownloads = useCallback((from: Screen) => {
    if (from !== "downloads") returnScreenRef.current = from;
    setEditing(false);
    setSidebarFocused(false);
    setScreen("downloads");
  }, []);

  // Guided flow state.
  const [titles, setTitles] = useState<CatalogTitle[]>([]);
  const [titlesLoading, setTitlesLoading] = useState(false);
  const [titleIndex, setTitleIndex] = useState(0);
  const [pickedTitle, setPickedTitle] = useState<CatalogTitle | undefined>(undefined);
  const [releaseIndex, setReleaseIndex] = useState(0);

  const compact =
    options.mobile === true || Boolean(process.env.TERMUX_VERSION) || size.columns < 76;
  const category = CATEGORIES[categoryIndex]!;
  const results = useMemo(
    () => sortResults(progress?.results ?? [], sort),
    [progress?.results, sort],
  );
  const selectedIndex = Math.max(0, results.findIndex((result) => result.id === selectedId));
  const selected = results[selectedIndex];
  const isSeries =
    pickedTitle?.type === "series" ||
    (pickedTitle === undefined && progress?.intent.canonicalType === "series");
  const tiers = useMemo(
    () => pickReleaseTiers(results, { series: isSeries }),
    [results, isSeries],
  );
  // A show gets a row per season; a film gets the three quality tiers.
  const seasons = useMemo(
    () => (isSeries ? pickSeasonChoices(results) : []),
    [results, isSeries],
  );
  // How many rows the release screen offers, and how the last one ("ALL") maps.
  const releaseChoices = (isSeries ? seasons.length : tiers.length) + 1;
  // Derived, not stored: the progress stream is the single source of truth, so
  // a header can never claim to be searching after every source has answered.
  const searching = progress === null || progress.completedSources < progress.totalSources;

  useEffect(() => {
    if (!stdout) return;
    const resize = () =>
      setSize({ columns: stdout.columns ?? 100, rows: stdout.rows ?? 28 });
    stdout.on("resize", resize);
    return () => {
      stdout.off("resize", resize);
    };
  }, [stdout]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  // Poll download count and VPN status for the header badge.
  useEffect(() => {
    if (!downloadManager) return;
    const tick = () => {
      const dls = downloadManager.getDownloads();
      setDownloadCount(dls.filter((d) => d.status === "downloading" || d.status === "queued").length);
      setVpnStatus(downloadManager.getVpnStatus());
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [downloadManager]);

  // Start initial torrent/magnet if passed on launch, matching torlink exactly.
  useEffect(() => {
    if (!initialTorrentOrMagnet || !downloadManager) return;
    setActionBusy(true);
    downloadManager
      .startDownloadFromUri(initialTorrentOrMagnet)
      .then(() => {
        setNotice("Download started.");
        setScreen("downloads");
      })
      .catch((err: Error) => setNotice(err.message))
      .finally(() => setActionBusy(false));
  }, [initialTorrentOrMagnet, downloadManager]);

  useEffect(() => {
    if (!results.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !results.some((result) => result.id === selectedId)) {
      setSelectedId(results[0]!.id);
    }
  }, [results, selectedId]);

  // ---- guided flow: resolve the typed name to a film or show -------------
  const catalogRequest = useRef(0);
  useEffect(() => {
    if (screen !== "titles" || !activeQuery) return;
    const requestId = ++catalogRequest.current;
    const controller = new AbortController();
    setTitlesLoading(true);
    setTitles([]);
    setTitleIndex(0);

    const mediaType = category.mediaType ?? options.mediaType;
    void engine
      .getCatalog()
      .search(activeQuery, {
        limit: 12,
        ...(mediaType ? { mediaType } : {}),
        signal: controller.signal,
      })
      .then((found) => {
        if (requestId !== catalogRequest.current || controller.signal.aborted) return;
        setTitles(found);
        if (found.length === 0) {
          // Not a film or show (a game, a Linux ISO, a person's name…): fall
          // back to the classic result list rather than showing an empty page.
          setPickedTitle(undefined);
          setSearchSpec({ query: activeQuery });
          setScreen("results");
        }
      })
      .catch(() => {
        if (requestId !== catalogRequest.current) return;
        setPickedTitle(undefined);
        setSearchSpec({ query: activeQuery });
        setScreen("results");
      })
      .finally(() => {
        if (requestId === catalogRequest.current) setTitlesLoading(false);
      });

    return () => controller.abort();
  }, [screen, activeQuery, category.mediaType, engine, options.mediaType]);

  // ---- search ------------------------------------------------------------
  useEffect(() => {
    if (searchSpec === null && topPeriod === null) return;
    const controller = new AbortController();
    setProgress(null);
    setNotice(null);

    const mediaType = category.mediaType ?? options.mediaType;
    const searchOptions: SearchOptions = {
      ...options,
      signal: controller.signal,
      ...(mediaType ? { mediaType } : {}),
      ...(topPeriod ? { top: topPeriod } : {}),
      ...(searchSpec?.canonical ? { canonical: searchSpec.canonical } : {}),
    };
    delete (searchOptions as SearchOptions & { mobile?: boolean }).mobile;
    const query = topPeriod ? "" : searchSpec?.query ?? "";

    let timer: ReturnType<typeof setTimeout> | null = null;
    let pendingProgress: typeof progress = null;

    const throttledSetProgress = (next: typeof progress) => {
      pendingProgress = next;
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        if (!controller.signal.aborted) {
          setProgress(pendingProgress);
        }
      }, 150);
    };

    void engine
      .search(query, searchOptions, (next) => {
        throttledSetProgress(next);
      })
      .then(async (report) => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (controller.signal.aborted) return;
        setProgress({
          ...report,
          completedSources: report.sources.length,
          totalSources: report.sources.length,
        } as SearchProgress);
        if (report.metadataFailures) {
          setNotice(`Metadata lookup failed for ${report.metadataFailures} result(s)`);
        }
        await new ResultStore().save(report.results).catch(() => undefined);
      })
      .catch((error: unknown) => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (!controller.signal.aborted) {
          setNotice(error instanceof Error ? error.message : String(error));
        }
      });

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [searchSpec, topPeriod, category.mediaType, engine, options, searchVersion]);

  const submit = (raw: string) => {
    const query = raw.trim();
    setEditing(false);
    setSidebarFocused(false);
    setSelectedId(null);
    setPickedTitle(undefined);
    setReleaseIndex(0);
    setTitles([]);
    setProgress(null);
    if (!query) {
      // Empty query = the category's best releases (press t to cycle).
      setDraft("");
      setActiveQuery(null);
      setTopPeriod(topPeriod ?? "popular");
      setScreen("results");
      setSearchVersion((version) => version + 1);
      return;
    }
    setDraft(query);
    setActiveQuery(query);
    setTopPeriod(null);
    setScreen("titles");
    setSearchVersion((version) => version + 1);
  };

  const openTitle = (title: CatalogTitle) => {
    setPickedTitle(title);
    setReleaseIndex(0);
    setProgress(null);
    setScreen("releases");
    setSearchSpec({
      query: title.name,
      canonical: {
        imdbId: title.imdbId,
        type: title.type,
        name: title.name,
        ...(title.year !== undefined ? { year: title.year } : {}),
      },
    });
  };

  const moveSelection = (delta: number) => {
    if (!results.length) return;
    setSelectedId(results[wrapIndex(selectedIndex, delta, results.length)]!.id);
  };

  const download = useCallback(
    (result: SearchResult | undefined) => {
      if (!result || !downloadManager) return;
      setActionBusy(true);
      // Everything else in the current list, best first: if this copy turns out
      // to be dead, the next one starts by itself.
      const alternatives = results.filter((entry) => entry.id !== result.id);
      downloadManager
        .startDownload(result, alternatives)
        .then(() => {
          setNotice(`Downloading ${truncate(result.title, 40)}`);
          openDownloads(screenRef.current);
        })
        .catch((err: Error) => setNotice(err.message))
        .finally(() => setActionBusy(false));
    },
    [downloadManager, openDownloads, results],
  );

  // Tell the person when a dead copy was swapped for a working one.
  useEffect(() => {
    if (!downloadManager) return;
    const onFallback = (_deadId: string, replacement: { title: string }, reason: string) => {
      setNotice(`That copy failed (${reason}) — trying ${truncate(replacement.title, 32)}`);
    };
    const onRelocated = (_from: string, to: string) => {
      setNotice(`Disk was full — downloading to ${truncate(to, 34)} instead`);
    };
    const onVpnDropped = (status: VpnStatus) => {
      setVpnStatus(status);
      setNotice("VPN dropped — downloads stopped by kill switch");
    };
    const onVpnRestored = (status: VpnStatus) => {
      setVpnStatus(status);
      setNotice(`VPN connected (${status.interfaceName ?? "tunnel"}) — resuming`);
    };
    downloadManager.on("fallback", onFallback);
    downloadManager.on("relocated", onRelocated);
    downloadManager.on("vpn-dropped", onVpnDropped);
    downloadManager.on("vpn-restored", onVpnRestored);
    return () => {
      downloadManager.off("fallback", onFallback);
      downloadManager.off("relocated", onRelocated);
      downloadManager.off("vpn-dropped", onVpnDropped);
      downloadManager.off("vpn-restored", onVpnRestored);
    };
  }, [downloadManager]);

  const performAction = async (action: Action) => {
    if (!selected || actionBusy) return;
    const actions = new MagnetActions();
    setActionBusy(true);
    try {
      if (action === "copy") {
        const uri = await actions.copy(selected);
        setNotice(uri.startsWith("magnet:") ? "Magnet copied to clipboard." : "Link copied to clipboard.");
      } else if (action === "open") {
        const uri = await actions.open(selected);
        setNotice(uri.startsWith("magnet:") ? "Opened in your torrent client." : "Opened in your browser.");
      } else {
        const destination = await actions.export(selected);
        setNotice(`Exported to ${destination}`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setActionBusy(false);
    }
  };

  useInput((input, key) => {
    if (key.ctrl && input === "c") {
      exit();
      return;
    }
    if (key.ctrl && input === "d" && downloadManager) {
      if (screen === "downloads") setScreen(returnScreenRef.current);
      else openDownloads(screen);
      return;
    }
    if (showHelp) {
      setShowHelp(false);
      return;
    }
    // `?` must work from the splash, which is exactly where someone is most
    // likely to need the key guide — and where the splash itself advertises it.
    if (input === "?") {
      setShowHelp(true);
      return;
    }
    if (screen === "splash" || editing) return;
    if (input === "q") {
      exit();
      return;
    }
    if (key.escape) {
      if (screen === "detail") setScreen("results");
      else if (screen === "downloads") setScreen(returnScreenRef.current);
      else if (screen === "results" && pickedTitle) setScreen("releases");
      else if (screen === "releases") setScreen("titles");
      else setScreen("splash");
      return;
    }
    if (input === "w" && downloadManager) {
      if (screen === "downloads") setScreen(returnScreenRef.current);
      else openDownloads(screen);
      return;
    }
    if (screen === "downloads") return;

    // ---- guided flow keys ------------------------------------------------
    if (screen === "titles") {
      if (key.upArrow || input === "k") setTitleIndex((i) => wrapIndex(i, -1, titles.length));
      else if (key.downArrow || input === "j") setTitleIndex((i) => wrapIndex(i, 1, titles.length));
      else if (key.return && titles[titleIndex]) openTitle(titles[titleIndex]!);
      else if (input === "/") setEditing(true);
      return;
    }
    if (screen === "releases") {
      if (key.upArrow || input === "k") setReleaseIndex((i) => wrapIndex(i, -1, releaseChoices));
      else if (key.downArrow || input === "j") setReleaseIndex((i) => wrapIndex(i, 1, releaseChoices));
      else if (key.return) {
        if (isSeries) {
          if (releaseIndex < seasons.length) download(seasons[releaseIndex]!.result);
          else setScreen("results");
        } else if (releaseIndex < tiers.length) download(tiers[releaseIndex]!.result);
        else setScreen("results");
      } else if (input === "/") setEditing(true);
      return;
    }

    if (input === "/") {
      setEditing(true);
      setSidebarFocused(false);
      return;
    }
    if (input === "r") {
      setSearchVersion((version) => version + 1);
      return;
    }
    if (input === "t") {
      // Browse mode: cycle Popular → This week → New today.
      const next = nextTopPeriod(topPeriod);
      setTopPeriod(next);
      setActiveQuery(null);
      setDraft("");
      setPickedTitle(undefined);
      setSearchSpec({ query: "" });
      setScreen("results");
      setNotice(`${TOP_LABEL[next]} · ${TOP_DESCRIPTION[next]}`);
      setSearchVersion((version) => version + 1);
      return;
    }
    if (input === "y" || input === "m") {
      void performAction("copy");
      return;
    }
    if ((input === "d" || input === "D") && selected) {
      if (downloadManager) download(selected);
      else void performAction("open");
      return;
    }
    if (input === "o") {
      void performAction("open");
      return;
    }
    if (input === "e") {
      void performAction("export");
      return;
    }
    if (screen === "detail") {
      if (key.return && selected && downloadManager) download(selected);
      return;
    }
    if (input === "s") {
      setSort((current) => nextResultSort(current));
      return;
    }
    if (compact && input === "c") {
      setCategoryIndex((current) => wrapIndex(current, 1, CATEGORIES.length));
      return;
    }
    if (!compact && key.tab) {
      setSidebarFocused((focused) => !focused);
      return;
    }
    if (!compact && (key.leftArrow || input === "h")) {
      setSidebarFocused(true);
      return;
    }
    if (!compact && sidebarFocused) {
      if (key.rightArrow || key.return || input === "l") setSidebarFocused(false);
      else if (key.upArrow || input === "k") {
        setCategoryIndex((current) => wrapIndex(current, -1, CATEGORIES.length));
      } else if (key.downArrow || input === "j") {
        setCategoryIndex((current) => wrapIndex(current, 1, CATEGORIES.length));
      }
      return;
    }
    if (key.upArrow || input === "k") moveSelection(-1);
    else if (key.downArrow || input === "j") moveSelection(1);
    else if (key.return && selected) setScreen("detail");
  });

  // Ink clears the entire terminal when outputHeight >= stdout.rows (ink.js L121),
  // causing a full screen flash.  Keep a generous safety margin so rendered
  // height never reaches that threshold even with borders and padding.
  const layoutRows = Math.max(10, size.rows - 4);

  if (showHelp) {
    return <HelpView columns={size.columns} rows={layoutRows} notice={notice} />;
  }

  if (screen === "splash") {
    return (
      <SplashView
        columns={size.columns}
        rows={layoutRows}
        value={draft}
        setValue={setDraft}
        submit={submit}
        notice={notice}
        hasDownloads={Boolean(downloadManager)}
      />
    );
  }

  const heading = pickedTitle
    ? `${pickedTitle.name}${pickedTitle.year ? ` (${pickedTitle.year})` : ""}`
    : category.label;
  const contentWidth = compact ? size.columns - 4 : size.columns - 20;

  return (
    <Shell
      columns={size.columns}
      rows={layoutRows}
      category={heading}
      notice={notice}
      downloadCount={downloadCount}
      vpnStatus={vpnStatus}
    >
      {screen === "downloads" && downloadManager ? (
        <DownloadsPanel
          manager={downloadManager}
          config={engine.getConfig()}
          width={Math.max(30, size.columns - 4)}
          rows={layoutRows}
          compact={compact}
          active
        />
      ) : screen === "detail" && selected ? (
        <DetailView result={selected} width={Math.max(30, size.columns - 4)} />
      ) : screen === "titles" ? (
        <Box flexGrow={1} overflow="hidden">
          {!compact ? <Sidebar selected={categoryIndex} focused={sidebarFocused} /> : null}
          <Box flexDirection="column" flexGrow={1} minWidth={0}>
            <SearchBar
              value={draft}
              setValue={setDraft}
              submit={submit}
              editing={editing}
              setEditing={setEditing}
              width={contentWidth}
            />
            <TitlePicker
              titles={titles}
              selectedIndex={titleIndex}
              loading={titlesLoading}
              width={contentWidth}
              rows={layoutRows}
            />
          </Box>
        </Box>
      ) : screen === "releases" ? (
        <Box flexGrow={1} overflow="hidden">
          <Box flexDirection="column" flexGrow={1} minWidth={0}>
            <SearchBar
              value={draft}
              setValue={setDraft}
              submit={submit}
              editing={editing}
              setEditing={setEditing}
              width={contentWidth}
            />
            {isSeries ? (
              <SeasonPicker
                title={pickedTitle}
                seasons={seasons}
                releaseCount={results.length}
                selectedIndex={releaseIndex}
                loading={searching}
                width={contentWidth}
              />
            ) : (
              <ReleasePicker
                title={pickedTitle}
                tiers={tiers}
                releaseCount={results.length}
                selectedIndex={releaseIndex}
                loading={searching}
                width={contentWidth}
                rows={layoutRows}
              />
            )}
          </Box>
        </Box>
      ) : (
        <Box flexGrow={1} overflow="hidden">
          {!compact ? (
            <Sidebar selected={categoryIndex} focused={sidebarFocused} />
          ) : null}
          <Box flexDirection="column" flexGrow={1} minWidth={0}>
            <SearchBar
              value={draft}
              setValue={setDraft}
              submit={submit}
              editing={editing}
              setEditing={setEditing}
              width={contentWidth}
            />
            <SourceStatus
              runs={progress?.sources ?? []}
              sourceIds={engine.getSources().map((source) => source.id)}
              loading={searching}
              width={contentWidth}
            />
            <ResultsPanel
              results={results}
              selectedIndex={selectedIndex}
              sort={sort}
              loading={searching}
              cached={progress?.cached === true}
              top={topPeriod}
              runs={progress?.sources ?? []}
              rows={layoutRows}
              width={contentWidth}
              compact={compact}
            />
          </Box>
        </Box>
      )}
      <Footer
        compact={compact}
        screen={screen}
        busy={actionBusy}
        hasDownloads={!!downloadManager}
      />
    </Shell>
  );
}

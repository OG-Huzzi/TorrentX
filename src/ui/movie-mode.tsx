import { Box, Text } from "ink";
import type { CatalogTitle } from "../sources/cinemeta.js";
import type { ReleaseTier } from "../services/release-tiers.js";
import type { SeasonChoice } from "../services/season-choices.js";
import { describeRelease } from "../services/release-tiers.js";
import { truncate } from "../utils/text.js";
import { TUI_COLOR, TUI_ICON } from "./tui-theme.js";
import { visibleWindow } from "./tui-utils.js";

/**
 * "Which film do you mean?" — the first step of the guided flow.
 *
 * A meta-search for "dune" returns three films and a TV series. Asking the
 * question once, with years and ratings, is what makes the rest of the app
 * unambiguous — and it is the step that turns a wall of torrent names into
 * something a child can use.
 */
export function TitlePicker({
  titles,
  selectedIndex,
  loading,
  width,
  rows,
}: {
  titles: readonly CatalogTitle[];
  selectedIndex: number;
  loading: boolean;
  width: number;
  rows: number;
}) {
  const capacity = Math.max(3, Math.min(rows - 8, 12));
  const start = visibleWindow(selectedIndex, titles.length, capacity);
  const visible = titles.slice(start, start + capacity);
  const metaWidth = Math.max(10, Math.min(34, width - 34));

  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      width={Math.max(24, width)}
      borderStyle="round"
      borderColor={TUI_COLOR.rule}
      paddingX={1}
      overflow="hidden"
    >
      <Box justifyContent="space-between">
        <Text bold color={TUI_COLOR.text}>
          {`Which one?${titles.length ? `  (${titles.length})` : ""}`}
        </Text>
        <Text dimColor>{loading ? "looking up…" : "enter to open"}</Text>
      </Box>
      {titles.length === 0 ? (
        <Box flexGrow={1} justifyContent="center" alignItems="center">
          <Text color={TUI_COLOR.muted}>
            {loading ? "Finding the right title…" : "No film or show matched that name."}
          </Text>
        </Box>
      ) : (
        visible.map((title, offset) => {
          const here = start + offset === selectedIndex;
          return (
            <Box key={title.imdbId}>
              <Box width={3}>
                <Text bold color={TUI_COLOR.accent}>
                  {here ? TUI_ICON.pointer : ""}
                </Text>
              </Box>
              <Box width={Math.max(16, width - metaWidth - 6)} minWidth={0}>
                <Text
                  bold={here}
                  color={here ? TUI_COLOR.accentBright : TUI_COLOR.text}
                  wrap="truncate-end"
                >
                  {`${title.name}${title.year ? ` (${title.year})` : ""}`}
                </Text>
              </Box>
              <Box width={metaWidth} justifyContent="flex-end">
                <Text dimColor wrap="truncate-end">
                  {`${title.rating ? `★ ${title.rating.toFixed(1)}  ` : ""}${title.genres?.slice(0, 2).join(", ") ?? (title.type === "series" ? "series" : "movie")}`}
                </Text>
              </Box>
            </Box>
          );
        })
      )}
    </Box>
  );
}

/**
 * "Which season?" for a show, "which copy?" for a film.
 *
 * A film has one meaningful question — how good a copy. A nine-season series
 * cannot be browsed three quality tiers at a time, so it gets a row per season
 * (plus the complete pack), each already holding the release worth downloading.
 */
export function SeasonPicker({
  title,
  seasons,
  releaseCount,
  selectedIndex,
  loading,
  width,
}: {
  title: CatalogTitle | undefined;
  seasons: readonly SeasonChoice[];
  releaseCount: number;
  selectedIndex: number;
  loading: boolean;
  width: number;
}) {
  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      width={Math.max(24, width)}
      borderStyle="round"
      borderColor={TUI_COLOR.rule}
      paddingX={1}
      overflow="hidden"
    >
      <Box justifyContent="space-between">
        <Text bold color={TUI_COLOR.accentBright}>
          {title ? `${title.name}${title.year ? ` (${title.year})` : ""}` : "Seasons"}
        </Text>
        <Text dimColor>{loading ? "searching sources…" : `${releaseCount} releases`}</Text>
      </Box>
      {seasons.length === 0 ? (
        <Box flexGrow={1} justifyContent="center" alignItems="center" flexDirection="column">
          <Text color={TUI_COLOR.muted}>
            {loading ? "Finding seasons that will actually download…" : "No working copies found."}
          </Text>
          {!loading ? (
            <Text dimColor>Press esc and try another title, or a shorter name.</Text>
          ) : null}
        </Box>
      ) : (
        seasons.map((season, index) => {
          const here = index === selectedIndex;
          return (
            <Box key={`${season.label}-${index}`}>
              <Box width={3}>
                <Text bold color={TUI_COLOR.accent}>
                  {here ? TUI_ICON.pointer : ""}
                </Text>
              </Box>
              <Box width={3}>
                <Text color={season.episode ? TUI_COLOR.warn : TUI_COLOR.accentBright}>
                  {season.episode ? "▸" : "▣"}
                </Text>
              </Box>
              <Box width={13}>
                <Text bold={here} color={here ? TUI_COLOR.accentBright : TUI_COLOR.text}>
                  {season.label}
                </Text>
              </Box>
              <Box width={Math.max(14, width - 37)} minWidth={0}>
                <Text
                  bold={here}
                  color={here ? TUI_COLOR.accentBright : TUI_COLOR.text}
                  wrap="truncate-end"
                >
                  {describeRelease(season.result)}
                </Text>
              </Box>
              <Box width={14} minWidth={0}>
                <Text dimColor wrap="truncate-end">
                  {season.suspect
                    ? "  ⚠ one ep?"
                    : `  ${season.releaseCount} release${season.releaseCount === 1 ? "" : "s"}`}
                </Text>
              </Box>
            </Box>
          );
        })
      )}
      {seasons.length > 0 ? (
        <Box>
          <Box width={3}>
            <Text bold color={TUI_COLOR.accent}>
              {selectedIndex === seasons.length ? TUI_ICON.pointer : ""}
            </Text>
          </Box>
          <Box width={3}>
            <Text dimColor>≡</Text>
          </Box>
          <Box width={13}>
            <Text
              bold={selectedIndex === seasons.length}
              color={selectedIndex === seasons.length ? TUI_COLOR.accentBright : TUI_COLOR.muted}
            >
              ALL
            </Text>
          </Box>
          <Text dimColor wrap="truncate-end">
            {truncate(
              `see all ${releaseCount} releases, including single episodes`,
              Math.max(10, width - 24),
            )}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}

/**
 * "Which copy do you want?" — the second and last step for a film.
 *
 * Three plainly-labelled choices (sharpest / most seeders / smallest) plus the
 * full list for anyone who wants it. Pressing Enter downloads immediately.
 */
export function ReleasePicker({
  title,
  tiers,
  releaseCount,
  selectedIndex,
  loading,
  width,
  rows,
}: {
  title: CatalogTitle | undefined;
  tiers: readonly ReleaseTier[];
  releaseCount: number;
  selectedIndex: number;
  loading: boolean;
  width: number;
  rows: number;
}) {
  const rowsToShow = tiers.length + 1; // + "all releases"
  void rows;
  void rowsToShow;

  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      width={Math.max(24, width)}
      borderStyle="round"
      borderColor={TUI_COLOR.rule}
      paddingX={1}
      overflow="hidden"
    >
      <Box justifyContent="space-between">
        <Text bold color={TUI_COLOR.accentBright}>
          {title
            ? `${title.name}${title.year ? ` (${title.year})` : ""}`
            : "Releases"}
        </Text>
        <Text dimColor>{loading ? "searching sources…" : `${releaseCount} releases`}</Text>
      </Box>
      {tiers.length === 0 ? (
        <Box flexGrow={1} justifyContent="center" alignItems="center" flexDirection="column">
          <Text color={TUI_COLOR.muted}>
            {loading ? "Finding copies that will actually download…" : "No working copies found."}
          </Text>
          {!loading ? (
            <Text dimColor>Press esc and try another title, or a shorter name.</Text>
          ) : null}
        </Box>
      ) : (
        tiers.map((tier, index) => {
          const here = index === selectedIndex;
          return (
            <Box key={tier.id}>
              <Box width={3}>
                <Text bold color={TUI_COLOR.accent}>
                  {here ? TUI_ICON.pointer : ""}
                </Text>
              </Box>
              <Box width={3}>
                <Text color={tier.id === "best" ? TUI_COLOR.accentBright : TUI_COLOR.good}>
                  {tier.id === "best" ? "★" : tier.id === "good" ? TUI_ICON.done : "↓"}
                </Text>
              </Box>
              <Box width={8}>
                <Text bold={here} color={here ? TUI_COLOR.accentBright : TUI_COLOR.text}>
                  {tier.label}
                </Text>
              </Box>
              <Box width={Math.max(16, width - 30)} minWidth={0}>
                <Text
                  bold={here}
                  color={here ? TUI_COLOR.accentBright : TUI_COLOR.text}
                  wrap="truncate-end"
                >
                  {tier.scope ? `${tier.scope}  ·  ${describeRelease(tier.result)}` : describeRelease(tier.result)}
                </Text>
              </Box>
              <Box width={12} minWidth={0}>
                <Text dimColor wrap="truncate-end">{`  ${tier.hint}`}</Text>
              </Box>
            </Box>
          );
        })
      )}
      {tiers.length > 0 ? (
        <Box>
          <Box width={3}>
            <Text bold color={TUI_COLOR.accent}>
              {selectedIndex === tiers.length ? TUI_ICON.pointer : ""}
            </Text>
          </Box>
          <Box width={3}>
            <Text dimColor>≡</Text>
          </Box>
          <Box width={8}>
            <Text
              bold={selectedIndex === tiers.length}
              color={selectedIndex === tiers.length ? TUI_COLOR.accentBright : TUI_COLOR.muted}
            >
              ALL
            </Text>
          </Box>
          <Text dimColor wrap="truncate-end">
            {truncate(`see all ${releaseCount} releases`, Math.max(10, width - 20))}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}

import { Box, Text } from "ink";
import { memo, useEffect, useState } from "react";
import { sourceFailureLabel } from "../services/source-failure.js";
import type { SearchResult, SourceRun, TopPeriod } from "../types/search.js";
import { formatSize } from "../utils/size.js";
import { truncate } from "../utils/text.js";
import { topHeading } from "./top-labels.js";
import { sourceColor, sourceTag, TUI_COLOR, TUI_ICON } from "./tui-theme.js";
import { visibleWindow, type ResultSort } from "./tui-utils.js";

export const SourceStatus = memo(function SourceStatus({
  runs,
  sourceIds,
  loading,
  width,
}: {
  runs: readonly SourceRun[];
  sourceIds: readonly string[];
  loading: boolean;
  width: number;
}) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!loading) return;
    // 150ms keeps the spinner visible without causing excessive re-renders.
    const timer = setInterval(() => setFrame((current) => current + 1), 150);
    return () => clearInterval(timer);
  }, [loading]);
  const spinner = ["|", "/", "-", "\\"][frame % 4]!;

  return (
    <Box height={2} width={Math.max(10, width)} alignItems="center" overflow="hidden">
      <Text wrap="truncate-end">
        {sourceIds.map((source, index) => {
          const run = runs.find((item) => item.source === source);
          const marker = run?.error ? TUI_ICON.error : run ? TUI_ICON.done : spinner;
          const color = run?.error ? TUI_COLOR.bad : run ? TUI_COLOR.good : TUI_COLOR.accent;
          return (
            <Text key={source}>
              {index ? <Text dimColor>   </Text> : null}
              <Text color={color}>{marker}</Text>
              <Text color={sourceColor(source)}>{` ${sourceTag(source)}`}</Text>
              {run ? <Text dimColor>{` ${sourceFailureLabel(run)}`}</Text> : null}
            </Text>
          );
        })}
      </Text>
    </Box>
  );
});

export const ResultsPanel = memo(function ResultsPanel({
  results,
  selectedIndex,
  sort,
  loading,
  cached,
  top,
  runs,
  rows,
  width,
  compact,
}: {
  results: readonly SearchResult[];
  selectedIndex: number;
  sort: ResultSort;
  loading: boolean;
  cached: boolean;
  top: TopPeriod | null;
  runs?: readonly SourceRun[];
  rows: number;
  width: number;
  compact: boolean;
}) {
  const capacity = compact ? Math.max(2, Math.floor((rows - 11) / 2)) : Math.max(3, rows - 11);
  const start = visibleWindow(selectedIndex, results.length, capacity);
  const visible = results.slice(start, start + capacity);
  const titleWidth = Math.max(12, width - 39);
  const allFailed = !loading && !results.length && Boolean(runs?.length) && runs!.every((r) => Boolean(r.error));
  const firstError = allFailed ? runs!.find((r) => r.error)?.error : undefined;

  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      minHeight={5}
      borderStyle="round"
      borderColor={TUI_COLOR.rule}
      paddingX={1}
      overflow="hidden"
    >
      <Box justifyContent="space-between">
        <Text bold color={TUI_COLOR.text}>{`${top ? topHeading(top, results.length) : `All releases ${results.length ? `(${results.length})` : ""}`}`}</Text>
        <Text dimColor>{`${cached ? "cache  " : ""}sort: ${sort}${loading ? "  searching" : ""}`}</Text>
      </Box>
      {!results.length ? (
        <Box flexGrow={1} justifyContent="center" alignItems="center" flexDirection="column">
          <Text color={loading ? TUI_COLOR.accent : allFailed ? TUI_COLOR.bad : TUI_COLOR.muted}>
            {loading
              ? "Searching trusted sources…"
              : allFailed
                ? "Every source failed to respond."
                : "No working copies found."}
          </Text>
          {!loading ? (
            <Text dimColor>
              {allFailed
                ? `${firstError ? `${truncate(firstError, Math.max(20, width - 8))} · ` : ""}Try TORRENTX_DNS=doh, --tor, or \`torrentx doctor\`.`
                : "Try a shorter title, or the original-language name."}
            </Text>
          ) : null}
        </Box>
      ) : compact ? (
        visible.map((result, offset) => {
          const here = start + offset === selectedIndex;
          return (
            <Box key={result.id} flexDirection="column">
              <Text wrap="truncate-end" bold={here} color={here ? TUI_COLOR.accentBright : TUI_COLOR.text}>
                <Text color={TUI_COLOR.accent}>{here ? `${TUI_ICON.pointer} ` : "  "}</Text>
                {truncate(result.title, Math.max(12, width - 5))}
              </Text>
              <Text dimColor>
                {`   ${result.quality ?? "?"}  ${formatSize(result.sizeBytes)}  `}
                <Text color={result.seeders > 0 ? TUI_COLOR.good : TUI_COLOR.bad}>{`${result.seeders} seeds`}</Text>
                <Text color={sourceColor(result.source)}>{`  ${sourceTag(result.source)}`}</Text>
              </Text>
            </Box>
          );
        })
      ) : (
        <>
          <Box>
            <Box width={3}><Text dimColor> </Text></Box>
            <Box width={titleWidth}><Text bold dimColor>Release</Text></Box>
            <Box width={8}><Text bold dimColor>Quality</Text></Box>
            <Box width={10}><Text bold dimColor>Size</Text></Box>
            <Box width={8} justifyContent="flex-end"><Text bold dimColor>Seeds</Text></Box>
            <Box width={8} justifyContent="flex-end"><Text bold dimColor>Source</Text></Box>
          </Box>
          {visible.map((result, offset) => {
            const here = start + offset === selectedIndex;
            return (
              <Box key={result.id}>
                <Box width={3}><Text bold color={TUI_COLOR.accent}>{here ? TUI_ICON.pointer : ""}</Text></Box>
                <Box width={titleWidth}><Text bold={here} color={here ? TUI_COLOR.accentBright : TUI_COLOR.text} wrap="truncate-end">{result.title}</Text></Box>
                <Box width={8}><Text dimColor>{result.quality ?? "-"}</Text></Box>
                <Box width={10}><Text dimColor>{formatSize(result.sizeBytes)}</Text></Box>
                <Box width={8} justifyContent="flex-end"><Text color={result.seeders > 0 ? TUI_COLOR.good : TUI_COLOR.bad}>{result.seeders}</Text></Box>
                <Box width={8} justifyContent="flex-end"><Text color={sourceColor(result.source)}>{sourceTag(result.source)}</Text></Box>
              </Box>
            );
          })}
        </>
      )}
    </Box>
  );
});

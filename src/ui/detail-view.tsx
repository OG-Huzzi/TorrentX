import { Box, Text } from "ink";
import { describeRelease } from "../services/release-tiers.js";
import type { SearchResult } from "../types/search.js";
import { formatSize } from "../utils/size.js";
import { sourceColor, sourceTag, TUI_COLOR, TUI_ICON } from "./tui-theme.js";

export function DetailView({ result, width }: { result: SearchResult; width: number }) {
  const facts = [
    result.quality,
    result.codec,
    formatSize(result.sizeBytes),
    `${result.seeders} seeders`,
    `${result.leechers} leechers`,
  ].filter(Boolean);
  return (
    <Box flexDirection="column" flexGrow={1} paddingTop={1} overflow="hidden">
      <Box justifyContent="space-between">
        <Text bold color={TUI_COLOR.accentBright} wrap="truncate-end">{result.metadata?.title ?? result.title}</Text>
        <Text bold color={sourceColor(result.source)}>{sourceTag(result.source)}</Text>
      </Box>
      <Text color={TUI_COLOR.rule}>{"-".repeat(Math.max(1, width))}</Text>
      <Text dimColor>{facts.join(`  ${TUI_ICON.dot}  `)}</Text>
      <DetailRow label="Score" value={result.score.toFixed(1)} />
      <DetailRow label="Trusted" value={result.trusted ? "yes" : "no"} />
      <DetailRow label="Summary" value={describeRelease(result)} />
      {result.uploadedAt ? <DetailRow label="Uploaded" value={result.uploadedAt} /> : null}
      {result.language ? <DetailRow label="Language" value={result.language} /> : null}
      {result.metadata?.rating !== undefined ? <DetailRow label="Rating" value={result.metadata.rating.toFixed(1)} /> : null}
      {result.metadata?.genres?.length ? <DetailRow label="Genres" value={result.metadata.genres.join(", ")} /> : null}
      {result.metadata?.overview ? (
        <Box marginTop={1}><Text color={TUI_COLOR.text}>{result.metadata.overview}</Text></Box>
      ) : null}
      <Box marginTop={1}><Text dimColor>{result.magnetUri ? "Magnet available" : result.torrentUrl ? "Torrent URL available" : "Details page only"}</Text></Box>
    </Box>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Box width={11}><Text dimColor>{label}</Text></Box>
      <Text color={TUI_COLOR.text}>{value}</Text>
    </Box>
  );
}

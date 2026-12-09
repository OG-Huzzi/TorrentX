import { Box, Text } from "ink";
import { Shell } from "./shell.js";
import { TUI_COLOR } from "./tui-theme.js";

/**
 * The key guide.
 *
 * Laid out in two columns on purpose: as a single tall column the content was
 * taller than a 30-row terminal, and Ink clipped lines into each other
 * ("Browse: … new todayreleases"). Two columns fit any normal window.
 */
export function HelpView({
  columns,
  rows,
  notice,
}: {
  columns: number;
  rows: number;
  notice: string | null;
}) {
  // Two columns need room for two; below that the list is trimmed instead of
  // stacked, because stacking overflows the screen and Ink then clips lines
  // into each other.
  const twoColumns = columns >= 64;
  const showDownloads = rows >= 22;
  return (
    <Shell columns={columns} rows={rows} category="Keyboard" notice={notice}>
      <Box
        flexDirection="column"
        marginTop={1}
        borderStyle="round"
        borderColor={TUI_COLOR.accent}
        paddingX={2}
        paddingY={1}
        alignSelf="flex-start"
        overflow="hidden"
      >
        <Box flexDirection={twoColumns ? "row" : "column"}>
          <Box flexDirection="column" width={twoColumns ? 40 : undefined}>
            <Text bold color={TUI_COLOR.accentBright}>The easy path</Text>
            <Text><Text color={TUI_COLOR.accent}>1.</Text><Text dimColor>  Type a film or show name</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>2.</Text><Text dimColor>  Pick the right title</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>3.</Text><Text dimColor>  Pick BEST, GOOD or SMALL</Text></Text>
            <Box marginTop={1} flexDirection="column">
              <Text bold color={TUI_COLOR.accentBright}>Navigate</Text>
              <Text><Text color={TUI_COLOR.accent}>up/down</Text><Text dimColor>  Move the selection</Text></Text>
              <Text><Text color={TUI_COLOR.accent}>enter</Text><Text dimColor>  Open / download</Text></Text>
              <Text><Text color={TUI_COLOR.accent}>esc</Text><Text dimColor>  Back one step</Text></Text>
            </Box>
          </Box>
          <Box flexDirection="column" marginLeft={twoColumns ? 2 : 0} marginTop={twoColumns ? 0 : 1}>
            <Text bold color={TUI_COLOR.accentBright}>Actions</Text>
            <Text><Text color={TUI_COLOR.accent}>/</Text><Text dimColor>  New search</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>enter (empty)</Text><Text dimColor>  Browse best</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>t</Text><Text dimColor>  Browse: best / week / new</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>s</Text><Text dimColor>  Sort the list</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>D (shift)</Text><Text dimColor>  Download this release</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>d or o</Text><Text dimColor>  Open in torrent client</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>y or m</Text><Text dimColor>  Copy magnet</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>w / ^d</Text><Text dimColor>  Downloads (from anywhere)</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>q</Text><Text dimColor>  Quit</Text></Text>
          </Box>
        </Box>
        {showDownloads ? (
          <Box marginTop={1} flexDirection="column">
            <Text bold color={TUI_COLOR.accentBright}>In the downloads panel</Text>
            <Text><Text color={TUI_COLOR.accent}>enter</Text><Text dimColor>  Play the film</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>s</Text><Text dimColor>  Fetch subtitles</Text></Text>
            <Text><Text color={TUI_COLOR.accent}>o</Text><Text dimColor>  Open its folder</Text></Text>
          </Box>
        ) : null}
        <Box marginTop={1}><Text dimColor>Press any key to close</Text></Box>
      </Box>
    </Shell>
  );
}

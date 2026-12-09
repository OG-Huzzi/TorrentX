import { Box, Text } from "ink";
import { memo, type ReactNode } from "react";
import type { VpnStatus } from "../services/vpn-kill-switch.js";
import type { MediaType } from "../types/search.js";
import { truncate } from "../utils/text.js";
import { TextField } from "./text-field.js";
import { TUI_COLOR, TUI_ICON } from "./tui-theme.js";

export interface Category {
  label: string;
  mediaType: MediaType | undefined;
}

export const CATEGORIES: readonly Category[] = [
  { label: "All", mediaType: undefined },
  { label: "Movies", mediaType: "movie" },
  { label: "TV", mediaType: "tv" },
  { label: "Anime", mediaType: "anime" },
  { label: "Games", mediaType: "game" },
  { label: "Software", mediaType: "software" },
  { label: "Docs", mediaType: "documentary" },
];

export type Screen = "splash" | "titles" | "releases" | "results" | "detail" | "downloads";

export function Shell({
  columns,
  rows,
  category,
  notice,
  downloadCount,
  vpnStatus,
  children,
}: {
  columns: number;
  rows: number;
  category: string;
  notice: string | null;
  downloadCount?: number;
  vpnStatus?: VpnStatus | undefined;
  children: ReactNode;
}) {
  const noticeWidth = Math.max(0, columns - 44);
  const badge = downloadCount && downloadCount > 0 ? `  ↓${downloadCount}` : "";
  const vpnBadge = vpnStatus
    ? vpnStatus.up
      ? `  VPN:${vpnStatus.interfaceName ?? "on"}`
      : "  VPN:DOWN"
    : "";
  return (
    <Box flexDirection="column" height={rows} paddingX={1} overflow="hidden">
      <Box justifyContent="space-between">
        <Text>
          <Text bold color={TUI_COLOR.accent}>TORRENTX</Text>
          <Text dimColor>{`  /  ${category}`}</Text>
          {badge ? <Text color={TUI_COLOR.accent} bold>{badge}</Text> : null}
          {vpnBadge ? (
            <Text color={vpnStatus?.up ? TUI_COLOR.good : TUI_COLOR.bad} bold>
              {vpnBadge}
            </Text>
          ) : null}
        </Text>
        {notice && noticeWidth > 8 ? (
          <Text color={TUI_COLOR.good}>{truncate(notice, noticeWidth)}</Text>
        ) : null}
      </Box>
      <Text color={TUI_COLOR.rule}>{"-".repeat(Math.max(1, columns - 2))}</Text>
      {children}
    </Box>
  );
}

export function SplashView({
  columns,
  rows,
  value,
  setValue,
  submit,
  notice,
  hasDownloads,
}: {
  columns: number;
  rows: number;
  value: string;
  setValue(value: string): void;
  submit(value: string): void;
  notice: string | null;
  hasDownloads?: boolean;
}) {
  const width = Math.max(12, Math.min(72, columns - 2));
  return (
    <Box height={rows} flexDirection="column" alignItems="center" justifyContent="center">
      <Text bold color={TUI_COLOR.accentBright}>TORRENTX</Text>
      <Text color={TUI_COLOR.text}>Type any film or show. We find every copy.</Text>
      <Text dimColor>Movies  TV  Anime  Games  Software  Documentaries</Text>
      <Box
        marginTop={2}
        width={width}
        borderStyle="round"
        borderColor={TUI_COLOR.accent}
        paddingX={1}
      >
        <Text color={TUI_COLOR.accent}>{`${TUI_ICON.pointer} `}</Text>
        <TextField
          value={value}
          onChange={setValue}
          onSubmit={submit}
          active
          width={width - 6}
          placeholder="Type a movie or show name…"
        />
      </Box>
      <Box marginTop={1}>
        <Text color={TUI_COLOR.accent}>{TUI_ICON.enter}</Text>
        <Text dimColor> search     </Text>
        {hasDownloads ? (
          <>
            <Text color={TUI_COLOR.accent}>^d</Text>
            <Text dimColor> downloads     </Text>
          </>
        ) : null}
        <Text color={TUI_COLOR.accent}>^c</Text>
        <Text dimColor> quit     </Text>
        <Text color={TUI_COLOR.accent}>?</Text>
        <Text dimColor> all keys</Text>
      </Box>
      {notice ? <Text color={TUI_COLOR.warn}>{notice}</Text> : null}
    </Box>
  );
}

export function SearchBar({
  value,
  setValue,
  submit,
  editing,
  setEditing,
  width,
}: {
  value: string;
  setValue(value: string): void;
  submit(value: string): void;
  editing: boolean;
  setEditing(value: boolean): void;
  width: number;
}) {
  return (
    <Box width={Math.max(12, width)} borderStyle="round" borderColor={editing ? TUI_COLOR.accent : TUI_COLOR.rule} paddingX={1}>
      <Text color={TUI_COLOR.accent}>{`${TUI_ICON.pointer} `}</Text>
      <TextField
        value={value}
        onChange={setValue}
        onSubmit={submit}
        onCancel={() => setEditing(false)}
        active={editing}
        width={Math.max(10, width - 6)}
        placeholder="Search…"
      />
    </Box>
  );
}

export const Sidebar = memo(function Sidebar({
  selected,
  focused,
}: {
  selected: number;
  focused: boolean;
}) {
  return (
    <Box width={15} flexDirection="column" marginRight={1} paddingTop={1}>
      {CATEGORIES.map((item, index) => (
        <Box key={item.label}>
          <Box width={2}>
            {index === selected ? (
              <Text bold color={focused ? TUI_COLOR.accent : TUI_COLOR.rule}>{TUI_ICON.bar}</Text>
            ) : null}
          </Box>
          <Text
            bold={focused && index === selected}
            color={index === selected ? TUI_COLOR.accentBright : TUI_COLOR.muted}
            dimColor={index !== selected}
          >
            {item.label}
          </Text>
        </Box>
      ))}
    </Box>
  );
});

export const Footer = memo(function Footer({
  compact,
  screen,
  busy,
  hasDownloads,
}: {
  compact: boolean;
  screen: Screen;
  busy: boolean;
  hasDownloads: boolean;
}) {
  const dlHint = hasDownloads ? "   w downloads" : "";
  const hints =
    screen === "downloads"
      ? "esc back   enter play   s subtitles   o folder   p pause   x cancel   ? keys"
      : screen === "titles"
        ? "↑↓ pick a title   enter open   / search again   esc back   ? keys"
        : screen === "releases"
          ? `↑↓ choose   enter download   esc back${dlHint}   ? keys`
          : screen === "detail"
            ? `${hasDownloads ? "d/enter download   " : ""}esc back   o external   y copy   e export${dlHint}   ? keys`
            : compact
              ? `up/down move   d download   o external   / search   c category${dlHint}   ?`
              : `up/down move   d download   enter details   o external   y copy   s sort   / search${dlHint}   ? keys`;
  return (
    <Box height={1}>
      <Text wrap="truncate-end" color={busy ? TUI_COLOR.warn : TUI_COLOR.muted}>
        {busy ? "Working…" : hints}
      </Text>
    </Box>
  );
});

import { EventEmitter } from "node:events";
import os from "node:os";

export class VpnKillSwitchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VpnKillSwitchError";
  }
}

export interface VpnStatus {
  up: boolean;
  /** Configured spec: "auto" or an explicit interface name. */
  requested: string;
  /** Matched interface name when up (or exact requested name when down). */
  interfaceName?: string;
  /** Human-readable explanation when down. */
  reason?: string;
}

export interface NetworkInterfaceSummary {
  name: string;
  addresses: string[];
  vpnLike: boolean;
}

const VPN_NAME_PREFIX =
  /^(?:tun|tap|wg|utun|ppp|ipsec|nordlynx|proton|mullvad|tailscale)\d*/i;
const VPN_NAME_KEYWORD =
  /\b(?:wireguard|openvpn|nordlynx|protonvpn|mullvad|tailscale|wintun|tap-windows|anyconnect|expressvpn|surfshark|windscribe|pia|vpn)\b/i;

/**
 * Best-effort check for common VPN tunnel interface names across Linux
 * (`tun0`, `wg0`), macOS (`utun4`), and Windows (`WireGuard`, `NordLynx`,
 * `ProtonVPN`, `Mullvad`, `Wintun`, `OpenVPN`, `Tailscale`).
 */
export function isVpnInterfaceName(name: string): boolean {
  return VPN_NAME_PREFIX.test(name) || VPN_NAME_KEYWORD.test(name);
}

function isRoutableAddress(info: os.NetworkInterfaceInfo): boolean {
  if (info.internal || !info.address) return false;
  if (info.family === "IPv4") {
    return !info.address.startsWith("169.254.");
  }
  if (info.family === "IPv6") {
    return !info.address.toLowerCase().startsWith("fe80:");
  }
  return false;
}

/** True when an interface has at least one active non-internal, non-link-local IP. */
export function hasActiveAddress(
  infos: readonly os.NetworkInterfaceInfo[] | undefined,
): boolean {
  if (!infos?.length) return false;
  return infos.some(isRoutableAddress);
}

/** Summarize active non-loopback interfaces (used by `torrentx doctor`). */
export function listNetworkInterfaces(
  getInterfaces: () => NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces,
): NetworkInterfaceSummary[] {
  const raw = getInterfaces();
  const list: NetworkInterfaceSummary[] = [];
  for (const [name, infos] of Object.entries(raw)) {
    if (!infos?.length) continue;
    const addresses = infos.filter(isRoutableAddress).map((entry) => entry.address);
    if (addresses.length === 0) continue;
    list.push({ name, addresses, vpnLike: isVpnInterfaceName(name) });
  }
  return list;
}

/**
 * Evaluate whether the requested VPN interface (`"auto"` or explicit name)
 * is currently up with a routable IP address.
 */
export function checkVpnStatus(
  requested: string,
  getInterfaces: () => NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces,
): VpnStatus {
  const spec = requested.trim();
  const raw = getInterfaces();

  if (!spec || spec.toLowerCase() === "auto") {
    for (const [name, infos] of Object.entries(raw)) {
      if (isVpnInterfaceName(name) && hasActiveAddress(infos)) {
        return { up: true, requested: "auto", interfaceName: name };
      }
    }
    return {
      up: false,
      requested: "auto",
      reason: "No active VPN interface detected (run `torrentx doctor` to see interface names).",
    };
  }

  // Exact match first, then case-insensitive match (Windows adapter names vary in case).
  const entries = Object.entries(raw);
  const match =
    entries.find(([name]) => name === spec) ??
    entries.find(([name]) => name.toLowerCase() === spec.toLowerCase());

  if (!match) {
    return {
      up: false,
      requested: spec,
      interfaceName: spec,
      reason: `VPN interface "${spec}" is not present.`,
    };
  }

  const [matchedName, infos] = match;
  if (!hasActiveAddress(infos)) {
    return {
      up: false,
      requested: spec,
      interfaceName: matchedName,
      reason: `VPN interface "${matchedName}" has no active IP address.`,
    };
  }

  return { up: true, requested: spec, interfaceName: matchedName };
}

export interface VpnKillSwitchOptions {
  pollIntervalMs?: number;
  getInterfaces?: () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;
}

/**
 * Monitors a VPN interface and emits `"dropped"` / `"restored"` transitions
 * so TorrentX can immediately tear down peer/tracker/DHT traffic on drop and
 * optionally resume once the tunnel comes back.
 */
export class VpnKillSwitch extends EventEmitter {
  private readonly pollIntervalMs: number;
  private readonly getInterfaces: () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastUp: boolean;

  constructor(
    private readonly requested: string,
    options: VpnKillSwitchOptions = {},
  ) {
    super();
    this.pollIntervalMs = options.pollIntervalMs ?? 1_000;
    this.getInterfaces = options.getInterfaces ?? os.networkInterfaces;
    this.lastUp = this.status().up;
  }

  status(): VpnStatus {
    return checkVpnStatus(this.requested, this.getInterfaces);
  }

  assertUp(): VpnStatus {
    const current = this.status();
    if (!current.up) {
      throw new VpnKillSwitchError(`VPN kill switch active: ${current.reason ?? "VPN is down"}`);
    }
    return current;
  }

  /** Run one poll check immediately (also exposed for deterministic tests). */
  poll(): VpnStatus {
    const current = this.status();
    if (this.lastUp && !current.up) {
      this.lastUp = false;
      this.emit("dropped", current);
    } else if (!this.lastUp && current.up) {
      this.lastUp = true;
      this.emit("restored", current);
    }
    return current;
  }

  start(): void {
    if (this.timer) return;
    this.lastUp = this.status().up;
    this.timer = setInterval(() => {
      this.poll();
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }
}

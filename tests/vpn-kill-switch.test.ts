import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_DIR = path.join(os.tmpdir(), `torrentx-vpn-test-${Date.now()}`);
process.env.TORRENTX_STATE_DIR = TEST_DIR;
process.env.TORRENTX_DOWNLOAD_DIR = path.join(TEST_DIR, "dl");

let clientDestroyCalls = 0;
let clientInstances = 0;

class MockTorrent extends EventEmitter {
  infoHash = "deadbeef01234567890deadbeef01234567890ab";
  name = "Mock Torrent";
  length = 1000;
  progress = 0;
  downloadSpeed = 100;
  uploadSpeed = 0;
  uploaded = 0;
  downloaded = 100;
  numPeers = 4;
  ratio = 0;
  done = false;
  paused = false;
  destroyed = false;
  ready = false;
  torrentFile = undefined;
  pause() {
    this.paused = true;
  }
  resume() {
    this.paused = false;
  }
  destroy() {
    this.destroyed = true;
    this.emit("close");
  }
}

class MockClient extends EventEmitter {
  constructor() {
    super();
    clientInstances += 1;
  }
  destroy(cb?: () => void) {
    clientDestroyCalls += 1;
    cb?.();
  }
  add() {
    return new MockTorrent();
  }
}

vi.mock("webtorrent", () => ({ default: MockClient }));

const {
  VpnKillSwitch,
  checkVpnStatus,
  hasActiveAddress,
  isVpnInterfaceName,
  listNetworkInterfaces,
} = await import("../src/services/vpn-kill-switch.js");
const { DownloadManager } = await import("../src/services/download-manager.js");
const { HttpClient } = await import("../src/services/http-client.js");
const { createConfig } = await import("../src/core/config.js");
const { loadConfigFile } = await import("../src/core/config-file.js");

function iface(address: string, family: "IPv4" | "IPv6" = "IPv4", internal = false): os.NetworkInterfaceInfo {
  return family === "IPv4"
    ? { address, netmask: "255.255.255.0", family: "IPv4", mac: "00:00:00:00:00:00", internal, cidr: `${address}/24` }
    : { address, netmask: "ffff:ffff:ffff:ffff::", family: "IPv6", mac: "00:00:00:00:00:00", internal, scopeid: 0, cidr: `${address}/64` };
}

describe("VPN interface detection", () => {
  it("recognizes common Linux, macOS, and Windows VPN interface names", () => {
    for (const name of ["tun0", "wg0", "utun4", "NordLynx", "ProtonVPN", "Mullvad", "Tailscale", "ppp0"]) {
      expect(isVpnInterfaceName(name), name).toBe(true);
    }
    for (const name of ["eth0", "en0", "wlan0", "Wi-Fi", "Ethernet", "lo"]) {
      expect(isVpnInterfaceName(name), name).toBe(false);
    }
  });

  it("ignores loopback and link-local addresses when checking active tunnels", () => {
    expect(hasActiveAddress([iface("127.0.0.1", "IPv4", true)])).toBe(false);
    expect(hasActiveAddress([iface("fe80::1", "IPv6", false)])).toBe(false);
    expect(hasActiveAddress([iface("169.254.1.2", "IPv4", false)])).toBe(false);
    expect(hasActiveAddress([iface("10.8.0.2", "IPv4", false)])).toBe(true);
    expect(hasActiveAddress([iface("fd00::2", "IPv6", false)])).toBe(true);
  });

  it("auto-detects active VPN tunnels while ignoring idle utun interfaces", () => {
    const interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
      lo0: [iface("127.0.0.1", "IPv4", true)],
      en0: [iface("192.168.1.50", "IPv4", false)],
      utun0: [iface("fe80::1234", "IPv6", false)],
      utun4: [iface("10.66.0.2", "IPv4", false)],
    };

    const status = checkVpnStatus("auto", () => interfaces);
    expect(status).toEqual({ up: true, requested: "auto", interfaceName: "utun4" });

    const listed = listNetworkInterfaces(() => interfaces);
    expect(listed.map((i) => ({ name: i.name, vpnLike: i.vpnLike }))).toEqual([
      { name: "en0", vpnLike: false },
      { name: "utun4", vpnLike: true },
    ]);
  });

  it("matches explicit interface names case-insensitively and reports when missing", () => {
    const up = checkVpnStatus("nordlynx", () => ({
      NordLynx: [iface("10.5.0.2")],
    }));
    expect(up).toEqual({ up: true, requested: "nordlynx", interfaceName: "NordLynx" });

    const down = checkVpnStatus("wg0", () => ({
      eth0: [iface("192.168.1.50")],
    }));
    expect(down.up).toBe(false);
    expect(down.reason).toContain("wg0");
  });

  it("emits dropped and restored transitions when polling", () => {
    let vpnUp = true;
    const sw = new VpnKillSwitch("wg0", {
      pollIntervalMs: 60_000,
      getInterfaces: () => (vpnUp ? { wg0: [iface("10.0.0.2")] } : { eth0: [iface("192.168.1.2")] }),
    });

    const events: string[] = [];
    sw.on("dropped", () => events.push("dropped"));
    sw.on("restored", () => events.push("restored"));

    expect(sw.poll().up).toBe(true);
    vpnUp = false;
    expect(sw.poll().up).toBe(false);
    vpnUp = true;
    expect(sw.poll().up).toBe(true);

    expect(events).toEqual(["dropped", "restored"]);
    sw.stop();
  });
});

describe("VPN kill switch integration", () => {
  beforeEach(async () => {
    clientDestroyCalls = 0;
    clientInstances = 0;
    await mkdir(path.join(TEST_DIR, "dl"), { recursive: true });
  });

  afterEach(async () => {
    delete process.env.TORRENTX_VPN_INTERFACE;
    delete process.env.TORRENTX_VPN_KILL_SWITCH;
    vi.unstubAllGlobals();
    await rm(TEST_DIR, { recursive: true, force: true }).catch(() => undefined);
  });

  it("blocks downloads while VPN is down, destroys client on drop, and resumes only kill-switched items on reconnect", async () => {
    let vpnUp = false;
    const getInterfaces = () =>
      vpnUp ? { wg0: [iface("10.8.0.5")] } : { eth0: [iface("192.168.1.10")] };

    const manager = new DownloadManager(
      path.join(TEST_DIR, "dl"),
      { vpnInterface: "wg0" },
      { pollIntervalMs: 50, getInterfaces },
    );

    try {
      // Fail closed when VPN is down.
      await expect(
        manager.startDownloadFromUri("magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "Blocked"),
      ).rejects.toThrow(/VPN kill switch/i);

      // Bring VPN up and start two downloads; manually pause the second one.
      vpnUp = true;
      const first = await manager.startDownloadFromUri(
        "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "Active Film",
      );
      const second = await manager.startDownloadFromUri(
        "magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc",
        "User Paused Film",
      );
      await new Promise((r) => setTimeout(r, 80));
      await manager.pauseDownload(second.id);
      expect(clientInstances).toBe(1);

      // Drop VPN: kill switch must destroy the WebTorrent client and pause the active download.
      const droppedPromise = new Promise<void>((resolve) => manager.once("vpn-dropped", () => resolve()));
      vpnUp = false;
      await droppedPromise;

      expect(clientDestroyCalls).toBe(1);
      expect(manager.getDownload(first.id)?.status).toBe("paused");
      expect(manager.getDownload(second.id)?.status).toBe("paused");

      // Reconnect VPN: active film resumes with a fresh WebTorrent client,
      // while the user-paused film remains paused.
      const restoredPromise = new Promise<void>((resolve) => manager.once("vpn-restored", () => resolve()));
      vpnUp = true;
      await restoredPromise;
      await new Promise((r) => setTimeout(r, 120));

      expect(clientInstances).toBe(2);
      expect(manager.getDownload(first.id)?.status).toBe("downloading");
      expect(manager.getDownload(second.id)?.status).toBe("paused");
    } finally {
      await manager.destroy();
    }
  });

  it("blocks HttpClient requests when vpnInterface is set and down", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    const client = new HttpClient(createConfig({ vpnInterface: "definitely-not-a-real-vpn-999" }));
    await expect(client.text("https://example.com")).rejects.toThrow(/VPN kill switch/i);
    expect(fetchMock).not.toHaveBeenCalled();
    await client.destroy();
  });

  it("loads vpnInterface from config file and env vars", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "torrentx-vpn-cfg-"));
    try {
      const cfgPath = path.join(dir, "config.json");
      await writeFile(cfgPath, JSON.stringify({ vpnInterface: "tun0" }), "utf8");
      expect(loadConfigFile([cfgPath], dir).vpnInterface).toBe("tun0");

      process.env.TORRENTX_VPN_KILL_SWITCH = "1";
      expect(createConfig().vpnInterface).toBe("auto");

      process.env.TORRENTX_VPN_INTERFACE = "NordLynx";
      expect(createConfig().vpnInterface).toBe("NordLynx");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

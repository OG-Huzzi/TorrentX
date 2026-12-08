import { describe, expect, it, vi } from "vitest";
import { createConfig } from "../src/core/config.js";
import { executeDoctor } from "../src/commands/doctor.js";

describe("executeDoctor", () => {
  it("reports the machine's readiness and network mode", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const config = createConfig({
        tor: true,
        proxyFallback: false,
        dnsResolver: "doh",
      });
      await executeDoctor(config);

      const output = log.mock.calls.flat().join("\n");
      expect(output).toContain("node version");
      expect(output).toContain("webtorrent patches");
      expect(output).toContain("download dir");
      expect(output).toContain("state dir");
      expect(output).toContain("tor client");
      // A full disk is the most common reason a download refuses to start, so
      // the check must always be present.
      expect(output).toContain("free space");
      expect(output).toContain("tor(strict)");
      expect(output).toContain("dns=doh(");
    } finally {
      log.mockRestore();
      process.exitCode = 0;
    }
  });

  it("marks missing tor as a failure", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const config = createConfig({ torBinary: "/definitely/not/here" });
      await executeDoctor(config);

      const output = log.mock.calls.flat().join("\n");
      expect(output).toContain("FAIL  tor client");
      expect(process.exitCode).toBe(1);
    } finally {
      log.mockRestore();
      process.exitCode = 0;
    }
  });
});

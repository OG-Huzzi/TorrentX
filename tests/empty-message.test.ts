import { describe, expect, it } from "vitest";
import { emptyMessage } from "../src/ui/render.js";
import type { SearchReport } from "../src/types/search.js";

function report(over: Partial<SearchReport> = {}): SearchReport {
  return {
    query: "some film",
    intent: { query: "some film", preferredSources: [], terms: ["some", "film"] },
    results: [],
    sources: [],
    durationMs: 1,
    cached: false,
    ...over,
  };
}

describe("emptyMessage", () => {
  it("tells the person what to try when nothing was found", () => {
    const message = emptyMessage(report());
    expect(message).toContain("some film");
    expect(message).toMatch(/shorter title/i);
    // It must not read like the user misconfigured something.
    expect(message).not.toMatch(/active filters/i);
  });

  it("blames the connection when every source failed", () => {
    const message = emptyMessage(
      report({
        sources: [
          { source: "yts", durationMs: 1, resultCount: 0, cached: false, error: "timeout" },
          { source: "nyaa", durationMs: 1, resultCount: 0, cached: false, error: "blocked" },
        ],
      }),
    );
    expect(message).toMatch(/connection/i);
    expect(message).toContain("torrentx doctor");
  });

  it("still suggests a retry when some sources answered", () => {
    const message = emptyMessage(
      report({
        sources: [
          { source: "yts", durationMs: 1, resultCount: 0, cached: false },
          { source: "nyaa", durationMs: 1, resultCount: 0, cached: false, error: "timeout" },
        ],
      }),
    );
    expect(message).toMatch(/shorter title/i);
  });
});

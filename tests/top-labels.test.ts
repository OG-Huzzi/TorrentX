import { describe, expect, it } from "vitest";
import { nextTopPeriod, TOP_DESCRIPTION, TOP_LABEL, topHeading } from "../src/ui/top-labels.js";

describe("browse mode labels", () => {
  it("cycles popular → week → today → popular", () => {
    expect(nextTopPeriod(null)).toBe("popular");
    expect(nextTopPeriod("popular")).toBe("week");
    expect(nextTopPeriod("week")).toBe("today");
    expect(nextTopPeriod("today")).toBe("popular");
  });

  it("has a plain-language label for every mode", () => {
    for (const period of ["popular", "week", "today"] as const) {
      expect(TOP_LABEL[period]).toBeTruthy();
      expect(TOP_DESCRIPTION[period]).toBeTruthy();
      // No jargon: a person should understand the header at a glance.
      expect(TOP_LABEL[period]).not.toMatch(/top 100/i);
    }
  });

  it("puts the count in the heading when there is one", () => {
    expect(topHeading("popular", 0)).toBe("Popular");
    expect(topHeading("popular", 12)).toBe("Popular (12)");
  });
});

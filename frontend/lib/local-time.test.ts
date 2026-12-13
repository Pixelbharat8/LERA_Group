import { describe, expect, it } from "vitest";
import { localDateTime, localDay } from "./local-time";

describe("local-time", () => {
  // Built from local components, so the expectation holds in whatever zone the test runs in.
  const d = new Date(2026, 11, 13, 6, 5, 9); // 13 Dec 2026, 06:05:09 local

  it("names the local calendar day, not the UTC one", () => {
    expect(localDay(d)).toBe("2026-12-13");
  });

  it("gives a wall-clock timestamp with no zone suffix", () => {
    expect(localDateTime(d)).toBe("2026-12-13T06:05:09");
    expect(localDateTime(d)).not.toMatch(/Z$|[+-]\d\d:\d\d$/);
  });

  it("pads single-digit months, days and times", () => {
    expect(localDateTime(new Date(2026, 0, 2, 3, 4, 5))).toBe("2026-01-02T03:04:05");
  });
});

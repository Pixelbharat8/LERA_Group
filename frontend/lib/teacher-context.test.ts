import { describe, it, expect } from "vitest";
import { formatClassSchedule, isClassActive, toApiTime } from "./teacher-context";

describe("formatClassSchedule", () => {
  it("prefers an explicit schedule string", () => {
    expect(formatClassSchedule({ schedule: "Mon/Wed 6pm" })).toBe("Mon/Wed 6pm");
  });

  it("composes days + start–end from parts, trimming seconds", () => {
    expect(
      formatClassSchedule({ scheduleDays: "Mon,Wed", scheduleTimeStart: "18:00:00", scheduleTimeEnd: "19:30:00" })
    ).toBe("Mon,Wed 18:00–19:30");
  });

  it("falls back to just days when times are absent", () => {
    expect(formatClassSchedule({ scheduleDays: "Tue,Thu" })).toBe("Tue,Thu");
  });

  it("returns a TBD placeholder when nothing is set", () => {
    expect(formatClassSchedule({})).toBe("Schedule TBD");
  });
});

describe("isClassActive", () => {
  it("treats OPEN and ACTIVE as active", () => {
    expect(isClassActive("OPEN")).toBe(true);
    expect(isClassActive("ACTIVE")).toBe(true);
  });
  it("treats anything else as inactive", () => {
    expect(isClassActive("CLOSED")).toBe(false);
    expect(isClassActive("COMPLETED")).toBe(false);
    expect(isClassActive("")).toBe(false);
  });
});

describe("toApiTime", () => {
  it("pads a class time to HH:mm:ss", () => {
    expect(toApiTime("18:00")).toBe("18:00:00");
    expect(toApiTime("18:00:00")).toBe("18:00:00");
    expect(toApiTime("8:05")).toBe("08:05:00");
  });
  it("accepts Jackson's array form", () => {
    expect(toApiTime([18, 30])).toBe("18:30:00");
    expect(toApiTime([9, 0, 15])).toBe("09:00:15");
  });
  it("returns undefined rather than inventing a time", () => {
    expect(toApiTime(undefined)).toBeUndefined();
    expect(toApiTime(null)).toBeUndefined();
    expect(toApiTime("")).toBeUndefined();
    expect(toApiTime("TBD")).toBeUndefined();
    expect(toApiTime("25:00")).toBeUndefined();
  });
});

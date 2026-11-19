import { describe, it, expect, vi, beforeEach } from "vitest";
import * as api from "./api";
import {
  buildGradeRows,
  computeAttendanceRate,
  isCurrentEnrollment,
  SCHEDULE_TIME_UNSET,
  weeklySlotsFromClasses,
  workStateByAssignment,
  type StudentClassView,
} from "./student-context";

vi.mock("./api", () => ({ apiFetch: vi.fn() }));
const apiFetch = vi.mocked(api.apiFetch);

// Route apiFetch by URL fragment; an Error value rejects (to exercise catch paths).
function route(map: Record<string, unknown>) {
  apiFetch.mockImplementation((url: string) => {
    for (const [frag, val] of Object.entries(map)) {
      if (url.includes(frag)) {
        return val instanceof Error ? Promise.reject(val) : Promise.resolve(val);
      }
    }
    return Promise.resolve([]);
  });
}

describe("computeAttendanceRate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses LMS session marks first (PRESENT/LATE count as attended)", async () => {
    route({
      "session-attendance": [{ status: "PRESENT" }, { status: "LATE" }, { status: "ABSENT" }],
    });
    expect(await computeAttendanceRate("s1")).toBe(67); // 2/3
  });

  it("falls back to the stats endpoint's attendanceRate", async () => {
    route({ "session-attendance": [], "/stats": { attendanceRate: 85 } });
    expect(await computeAttendanceRate("s1")).toBe(85);
  });

  it("derives a rate from stats present/total when no direct rate", async () => {
    route({ "session-attendance": [], "/stats": { present: 3, total: 4 } });
    expect(await computeAttendanceRate("s1")).toBe(75);
  });

  it("falls through to the raw attendance list when stats errors", async () => {
    route({
      "session-attendance": [],
      "/stats": new Error("500"),
      "attendance?": [{ status: "PRESENT" }, { status: "ABSENT" }],
    });
    expect(await computeAttendanceRate("s1")).toBe(50);
  });

  it("returns 0 when there is no attendance data anywhere", async () => {
    route({ "session-attendance": [], "/stats": {}, "attendance?": [] });
    expect(await computeAttendanceRate("s1")).toBe(0);
  });
});

function cls(over: Partial<StudentClassView>): StudentClassView {
  return {
    id: "c1",
    className: "Starters A",
    courseName: "Starters",
    teacherName: "Ms Lan",
    schedule: "",
    room: "R1",
    status: "ACTIVE",
    enrollmentStatus: "ACTIVE",
    scheduleDays: "Mon,Wed",
    scheduleTimeStart: "17:30:00",
    scheduleTimeEnd: "19:00:00",
    ...over,
  };
}

describe("isCurrentEnrollment", () => {
  it("accepts ACTIVE / ENROLLED (any case) and a missing status", () => {
    expect(isCurrentEnrollment("ACTIVE")).toBe(true);
    expect(isCurrentEnrollment("enrolled")).toBe(true);
    expect(isCurrentEnrollment("")).toBe(true);
    expect(isCurrentEnrollment(undefined)).toBe(true);
  });

  it("rejects dropped, completed and transferred enrolments", () => {
    expect(isCurrentEnrollment("DROPPED")).toBe(false);
    expect(isCurrentEnrollment("COMPLETED")).toBe(false);
    expect(isCurrentEnrollment("TRANSFERRED")).toBe(false);
  });
});

describe("weeklySlotsFromClasses", () => {
  it("builds one slot per day at the class's real time", () => {
    const slots = weeklySlotsFromClasses([cls({})]);
    expect(slots.map((s) => [s.day, s.startTime, s.endTime])).toEqual([
      ["Monday", "17:30", "19:00"],
      ["Wednesday", "17:30", "19:00"],
    ]);
  });

  it("never invents a time for a class that has days but no time", () => {
    const slots = weeklySlotsFromClasses([
      cls({ scheduleDays: "Sat", scheduleTimeStart: "", scheduleTimeEnd: "" }),
    ]);
    expect(slots).toHaveLength(1);
    expect(slots[0].startTime).toBe(SCHEDULE_TIME_UNSET);
    expect(slots[0].endTime).toBe(SCHEDULE_TIME_UNSET);
  });

  it("leaves out dropped and completed enrolments", () => {
    const slots = weeklySlotsFromClasses([
      cls({ id: "a", enrollmentStatus: "DROPPED" }),
      cls({ id: "b", enrollmentStatus: "COMPLETED" }),
      cls({ id: "c", enrollmentStatus: "ACTIVE", scheduleDays: "Sun" }),
    ]);
    expect(slots.map((s) => s.id)).toEqual(["c-Sunday"]);
  });
});

describe("workStateByAssignment", () => {
  it("has no entry for an assignment that was never handed in", () => {
    expect(workStateByAssignment([]).has("7")).toBe(false);
  });

  it("reports SUBMITTED for ungraded work, including LATE and PENDING_REVIEW rows", () => {
    const m = workStateByAssignment([
      { id: "s1", assignmentId: 7, status: "SUBMITTED", submittedAt: "2026-11-01T10:00:00" },
      { id: "s2", assignmentId: 8, status: "LATE", submittedAt: "2026-11-02T10:00:00" },
    ]);
    expect(m.get("7")?.status).toBe("SUBMITTED");
    expect(m.get("8")).toMatchObject({ status: "SUBMITTED", isLate: true, score: null });
  });

  it("reports GRADED with the score and feedback from the submission row", () => {
    const m = workStateByAssignment([
      { id: "s1", assignmentId: 7, status: "GRADED", score: 8, feedback: "Good", submittedAt: "2026-11-01T10:00:00" },
    ]);
    expect(m.get("7")).toMatchObject({ status: "GRADED", score: 8, feedback: "Good" });
  });

  it("prefers the graded row when an assignment has several submissions", () => {
    const m = workStateByAssignment([
      { id: "s1", assignmentId: 7, status: "GRADED", score: 5, submittedAt: "2026-11-01T10:00:00" },
      { id: "s2", assignmentId: 7, status: "SUBMITTED", submittedAt: "2026-11-03T10:00:00" },
    ]);
    expect(m.get("7")).toMatchObject({ status: "GRADED", score: 5 });
  });
});

describe("buildGradeRows", () => {
  const classes = new Map([["c1", "Starters A"]]);

  it("takes max score, date and grader from the result row and type/class from the exam", () => {
    const [row] = buildGradeRows(
      [{ id: "r1", examId: "e1", score: 18, maxScore: 20, percentage: 90, grade: "A",
         examName: "Unit 3 Quiz", examDate: "2026-10-02", gradedByName: "Ms Lan" }],
      [{ id: "e1", classId: "c1", examType: "UNIT_TEST", name: "Unit 3 Quiz", maxScore: 20 }],
      classes
    );
    expect(row).toMatchObject({
      examName: "Unit 3 Quiz", examType: "UNIT_TEST", score: 18, maxScore: 20, percentage: 90,
      grade: "A", examDate: "2026-10-02", className: "Starters A", teacherName: "Ms Lan",
    });
  });

  it("invents nothing when the exam is not available: no 'Class', no 'TEST', no /100", () => {
    const [row] = buildGradeRows(
      [{ id: "r1", examId: "gone", score: 7, examName: "Old exam" }],
      [],
      classes
    );
    expect(row.className).toBe("");
    expect(row.examType).toBe("");
    expect(row.teacherName).toBe("");
    expect(row.maxScore).toBeNull();
    expect(row.percentage).toBeNull();
    expect(row.examDate).toBe("");
  });

  it("still uses the result row's own maxScore for a finished class", () => {
    const [row] = buildGradeRows([{ id: "r1", examId: "gone", score: 15, maxScore: 30 }], [], classes);
    expect(row.maxScore).toBe(30);
    expect(row.percentage).toBe(50);
  });
});

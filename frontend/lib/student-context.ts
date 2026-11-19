import { apiFetch } from "./api";
import { formatClassSchedule } from "./teacher-context";

export type StudentRow = {
  id: string;
  userId?: string;
  fullname?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  studentCode?: string;
  student_code?: string;
  centerId?: string;
  status?: string;
  email?: string;
  phone?: string;
  dateOfBirth?: string;
  date_of_birth?: string;
  gender?: string;
  address?: string;
  city?: string;
  country?: string;
  enrollmentDate?: string;
  created_at?: string;
  emergencyContact?: string;
  emergency_contact?: string;
  emergencyPhone?: string;
  emergency_phone?: string;
  profileImage?: string;
  avatar?: string;
  center?: { name?: string };
  centerName?: string;
  // The names the Student entity really serialises (the block above is mostly legacy guesses).
  fullnameVi?: string;
  avatarUrl?: string;
  schoolName?: string;
  grade?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
};

/** Resolves {@code students.id} for the logged-in student (JWT user). */
export async function resolveMyStudent(): Promise<StudentRow | null> {
  try {
    return (await apiFetch("/api/students/self")) as StudentRow;
  } catch (err) {
    // 404 = this account has no student record. Anything else (500, 502, network) is a failure
    // and must reach the page as one — otherwise an outage reads as "no record linked".
    if ((err as { status?: number })?.status === 404) return null;
    throw err;
  }
}

export async function resolveMyStudentId(): Promise<string | null> {
  const row = await resolveMyStudent();
  return row?.id ?? null;
}

export type ClassHistoryEntry = {
  id: string;
  classId: string;
  className?: string;
  classCode?: string;
  teacherId?: string;
  room?: string;
  status?: string;
  enrollmentDate?: string;
  startDate?: string;
  endDate?: string;
};

export async function loadMyClassHistory(studentId: string): Promise<ClassHistoryEntry[]> {
  const data = await apiFetch(`/api/students/${studentId}/class-history`).catch(() => []);
  return Array.isArray(data) ? (data as ClassHistoryEntry[]) : [];
}

export type StudentClassView = {
  id: string;
  className: string;
  courseName: string;
  teacherName: string;
  schedule: string;
  room: string;
  status: string;
  /** The ENROLMENT's own status (ACTIVE, DROPPED, COMPLETED…); "" when the API did not send one. */
  enrollmentStatus: string;
  scheduleDays?: string;
  scheduleTimeStart?: string;
  scheduleTimeEnd?: string;
};

/** Enriched class list for student dashboards (history + class row). */
export async function loadMyClasses(studentId: string): Promise<StudentClassView[]> {
  const history = await loadMyClassHistory(studentId);
  const programs = (await apiFetch("/api/programs/active").catch(() => [])) as {
    id: string;
    name?: string;
    programName?: string;
  }[];
  const programById = new Map(
    programs.map((p) => [String(p.id), p.name || p.programName || ""])
  );

  return Promise.all(
    history.map(async (h) => {
      const classId = String(h.classId);
      const cls = (await apiFetch(`/api/classes/${classId}`).catch(() => null)) as Record<
        string,
        unknown
      > | null;
      let teacherName = "";
      const teacherId = h.teacherId || (cls?.teacherId ? String(cls.teacherId) : "");
      if (teacherId) {
        try {
          // Safe contact projection — students/parents can't read the full
          // teacher entity (PII), so use /contact, which returns the name only.
          const t = (await apiFetch(`/api/teachers/${teacherId}/contact`, {}, { silent: true })) as {
            fullname?: string;
            name?: string;
          };
          teacherName = t?.fullname || t?.name || "";
        } catch {
          teacherName = "";
        }
      }
      const programName = cls?.programId
        ? programById.get(String(cls.programId)) || ""
        : "";
      return {
        id: classId,
        className: h.className || String(cls?.name ?? "Class"),
        courseName: programName || h.className || "Course",
        teacherName: teacherName || "Teacher",
        schedule: cls
          ? formatClassSchedule(cls as Parameters<typeof formatClassSchedule>[0])
          : "Schedule TBD",
        room: h.room || (cls?.room ? String(cls.room) : "TBD"),
        status: h.status || String(cls?.status ?? "OPEN"),
        enrollmentStatus: h.status ? String(h.status) : "",
        scheduleDays: cls?.scheduleDays ? String(cls.scheduleDays) : "",
        scheduleTimeStart: cls?.scheduleTimeStart ? String(cls.scheduleTimeStart) : "",
        scheduleTimeEnd: cls?.scheduleTimeEnd ? String(cls.scheduleTimeEnd) : "",
      };
    })
  );
}

/**
 * True while the student is still attending the class. `class-history` returns every enrolment
 * the student ever had, so dropped / completed / transferred ones must be excluded from
 * anything described as current or upcoming. Same rule as the backend
 * (ScheduleController, ExamController): ACTIVE or ENROLLED. A missing status counts as
 * current — the column defaults to ACTIVE.
 */
export function isCurrentEnrollment(status?: string | null): boolean {
  const s = String(status ?? "").trim().toUpperCase();
  return s === "" || s === "ACTIVE" || s === "ENROLLED";
}

/** Placeholder a slot carries when the class has days but no time recorded. */
export const SCHEDULE_TIME_UNSET = "TBD";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function normalizeDayName(raw: string): string {
  const s = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    sun: "Sunday",
    sunday: "Sunday",
    mon: "Monday",
    monday: "Monday",
    tue: "Tuesday",
    tues: "Tuesday",
    tuesday: "Tuesday",
    wed: "Wednesday",
    wednesday: "Wednesday",
    thu: "Thursday",
    thur: "Thursday",
    thurs: "Thursday",
    thursday: "Thursday",
    fri: "Friday",
    friday: "Friday",
    sat: "Saturday",
    saturday: "Saturday",
  };
  return map[s] || raw;
}

function dayNumber(day: string): number {
  const idx = DAY_NAMES.indexOf(day);
  return idx >= 0 ? idx : 1;
}

export type StudentScheduleSlot = {
  id: string;
  day: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  className: string;
  courseName: string;
  teacherName: string;
  room: string;
};

/**
 * Weekly slots from each class's recurring schedule (`classes.schedule_days` +
 * `schedule_time_start/end`). Only current enrolments produce slots. A class with days but no
 * recorded time yields slots whose times are {@link SCHEDULE_TIME_UNSET} — never an invented
 * 09:00–10:30.
 */
export function weeklySlotsFromClasses(classes: StudentClassView[]): StudentScheduleSlot[] {
  const slots: StudentScheduleSlot[] = [];

  for (const cls of classes) {
    if (!isCurrentEnrollment(cls.enrollmentStatus)) continue;
    const days = Array.from(
      new Set(
        String(cls.scheduleDays || "")
          .split(/[,;]+/)
          .map((d) => normalizeDayName(d))
          .filter(Boolean)
      )
    );
    const startTime = cls.scheduleTimeStart
      ? String(cls.scheduleTimeStart).slice(0, 5)
      : SCHEDULE_TIME_UNSET;
    const endTime = cls.scheduleTimeEnd
      ? String(cls.scheduleTimeEnd).slice(0, 5)
      : SCHEDULE_TIME_UNSET;

    for (const day of days) {
      slots.push({
        id: `${cls.id}-${day}`,
        day,
        dayNumber: dayNumber(day),
        startTime,
        endTime,
        className: cls.className,
        courseName: cls.courseName,
        teacherName: cls.teacherName,
        room: cls.room,
      });
    }
  }

  return slots.sort((a, b) => a.dayNumber - b.dayNumber || a.startTime.localeCompare(b.startTime));
}

/** Weekly slots for a student (reuses {@link loadMyClasses} — no extra class fetches). */
export async function loadMyWeeklySchedule(studentId: string): Promise<StudentScheduleSlot[]> {
  return weeklySlotsFromClasses(await loadMyClasses(studentId));
}

export type SubmissionRow = {
  id: string;
  assignmentId: number | string;
  studentId?: string;
  status?: string;
  score?: number | null;
  feedback?: string | null;
  submittedAt?: string | null;
  gradedAt?: string | null;
  isLate?: boolean | null;
};

/**
 * The student's own submission rows. Throws when the request fails: callers must not treat
 * "could not load" as "nothing submitted", or handed-in work shows as still to do.
 */
export async function loadSubmissionsForStudent(studentId: string): Promise<SubmissionRow[]> {
  const data = await apiFetch(`/api/assignment-submissions/student/${studentId}`);
  if (Array.isArray(data)) return data as SubmissionRow[];
  if (Array.isArray(data?.content)) return data.content as SubmissionRow[];
  return [];
}

export type AssignmentWorkState = {
  status: "SUBMITTED" | "GRADED";
  score: number | null;
  feedback: string;
  submittedAt: string;
  isLate: boolean;
};

function isGradedSubmission(r: SubmissionRow): boolean {
  return String(r.status ?? "").toUpperCase() === "GRADED" || r.score != null;
}

/**
 * Collapses submission rows to one state per assignment id. Where is the state of a piece of
 * work? On the SUBMISSION — the assignment row has no status/grade/feedback (its `isGraded`
 * only means "counts toward the grade"). A graded row wins; otherwise the latest submission.
 * An assignment with no entry in the map has not been handed in.
 */
export function workStateByAssignment(rows: SubmissionRow[]): Map<string, AssignmentWorkState> {
  const best = new Map<string, SubmissionRow>();
  for (const r of rows) {
    if (r.assignmentId == null) continue;
    const key = String(r.assignmentId);
    const cur = best.get(key);
    if (!cur) {
      best.set(key, r);
      continue;
    }
    const rGraded = isGradedSubmission(r);
    const curGraded = isGradedSubmission(cur);
    if (rGraded !== curGraded) {
      if (rGraded) best.set(key, r);
      continue;
    }
    if (String(r.submittedAt ?? "") > String(cur.submittedAt ?? "")) best.set(key, r);
  }
  const out = new Map<string, AssignmentWorkState>();
  best.forEach((r, key) => {
    out.set(key, {
      status: isGradedSubmission(r) ? "GRADED" : "SUBMITTED",
      score: r.score ?? null,
      feedback: r.feedback ? String(r.feedback) : "",
      submittedAt: r.submittedAt ? String(r.submittedAt) : "",
      isLate: r.isLate === true || String(r.status ?? "").toUpperCase() === "LATE",
    });
  });
  return out;
}

export type GradeRow = {
  id: string;
  examName: string;
  /** Real exam type (QUIZ, MIDTERM, FINAL, UNIT_TEST…); "" when it is not known. */
  examType: string;
  score: number;
  /** null when neither the result nor the exam records a maximum — never assumed to be 100. */
  maxScore: number | null;
  percentage: number | null;
  /** Stored letter grade; "" when none was stored. */
  grade: string;
  feedback: string;
  /** ISO date of the exam; "" when not recorded. */
  examDate: string;
  /** Name of the class the exam belongs to; "" when it cannot be resolved. */
  className: string;
  /** Who graded it; "" when not recorded. */
  teacherName: string;
};

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Turns `/api/exam-results/student/{id}` rows into grade cards. The result row itself carries
 * examName, examDate, maxScore and gradedByName; the exam (from `/api/exams?studentId=`) adds
 * the type and the class. Nothing is filled in with a placeholder: an Exam has no subject, and
 * an unknown class / type / maximum stays empty for the page to omit.
 */
export function buildGradeRows(
  results: Record<string, unknown>[],
  exams: Record<string, unknown>[],
  classNameById: Map<string, string>
): GradeRow[] {
  const examById = new Map(exams.map((e) => [String(e.id), e]));
  return results.map((g) => {
    const exam = examById.get(String(g.examId ?? "")) ?? {};
    const score = numOrNull(g.score) ?? 0;
    const maxScore = numOrNull(g.maxScore) ?? numOrNull(exam.maxScore);
    const stored = numOrNull(g.percentage);
    const percentage =
      stored !== null
        ? Math.round(stored * 10) / 10
        : maxScore !== null && maxScore > 0 && g.score != null
          ? Math.round((score / maxScore) * 100)
          : null;
    return {
      id: String(g.id),
      examName: String(g.examName || exam.name || ""),
      examType: String(exam.examType || "").toUpperCase(),
      score,
      maxScore,
      percentage,
      grade: g.grade ? String(g.grade) : "",
      feedback: g.feedback ? String(g.feedback) : "",
      examDate: String(g.examDate || exam.examDate || ""),
      className: exam.classId ? classNameById.get(String(exam.classId)) || "" : "",
      teacherName: g.gradedByName ? String(g.gradedByName) : "",
    };
  });
}

/** Loads and builds the grade cards for one student (their own, or a parent's linked child). */
export async function loadGradeRows(studentId: string): Promise<GradeRow[]> {
  const [results, exams, history] = await Promise.all([
    apiFetch(`/api/exam-results/student/${studentId}`),
    apiFetch(`/api/exams?studentId=${studentId}`).catch(() => []),
    loadMyClassHistory(studentId),
  ]);
  const list = (x: unknown): Record<string, unknown>[] =>
    Array.isArray(x)
      ? x
      : Array.isArray((x as { content?: unknown })?.content)
        ? ((x as { content: Record<string, unknown>[] }).content)
        : [];
  const classNameById = new Map(
    history.filter((h) => h.className).map((h) => [String(h.classId), String(h.className)])
  );
  return buildGradeRows(list(results), list(exams), classNameById);
}

export type SessionAttendanceRow = {
  id: string;
  sessionId: string;
  studentId: string;
  status: string;
  notes?: string;
};

export async function loadMySessionAttendance(studentId: string): Promise<SessionAttendanceRow[]> {
  const data = await apiFetch(`/api/session-attendance/student/${studentId}`).catch(() => []);
  return Array.isArray(data) ? (data as SessionAttendanceRow[]) : [];
}

export type AttendanceDisplayRecord = {
  id: string;
  date: string;
  className: string;
  status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";
  notes: string;
};

/** Batch class-session lookup (deduped) so a row can show the real session date and class. */
async function loadSessionsById(
  sessionIds: (string | undefined)[]
): Promise<Map<string, { sessionDate?: string; classId?: string }>> {
  const unique = Array.from(new Set(sessionIds.filter(Boolean).map(String)));
  const sessions = await Promise.all(
    unique.map((sid) => apiFetch(`/api/class-sessions/${sid}`).catch(() => null))
  );
  return new Map(
    sessions
      .filter(Boolean)
      .map((s: { id: string; sessionDate?: string; classId?: string }) => [String(s.id), s])
  );
}

/** LMS session marks first; payroll rows as fallback (student/parent views). */
export async function loadAttendanceRecordsForStudent(
  studentId: string
): Promise<AttendanceDisplayRecord[]> {
  const classById = new Map(
    (await loadMyClasses(studentId)).map((c) => [c.id, c.className])
  );
  const lmsRows = await loadMySessionAttendance(studentId);
  if (lmsRows.length > 0) {
    const sessionById = await loadSessionsById(lmsRows.map((r) => r.sessionId));
    return lmsRows.map((row) => {
      const session = sessionById.get(row.sessionId) as
        | { sessionDate?: string; classId?: string }
        | undefined;
      return {
        id: row.id,
        date: String(session?.sessionDate ?? new Date().toISOString().split("T")[0]),
        className: classById.get(String(session?.classId ?? "")) || "Class",
        status: row.status as AttendanceDisplayRecord["status"],
        notes: String(row.notes ?? ""),
      };
    });
  }
  const data = (await apiFetch(`/api/attendance?studentId=${encodeURIComponent(studentId)}`).catch(
    () => []
  )) as Record<string, unknown>[];
  if (!Array.isArray(data)) return [];
  // attendance_service rows (what the centre-admin attendance page writes) carry only a
  // sessionId — no date and no class. Resolving the session gives the real lesson date and
  // class; previously every row fell through to `new Date()`, so a whole term of attendance
  // rendered as today, with the class shown as the literal word "Class".
  const sessionById = await loadSessionsById(data.map((a) => a.sessionId as string | undefined));
  return data.map((a) => {
    const session = sessionById.get(String(a.sessionId ?? ""));
    return {
      id: String(a.id ?? `${a.sessionId}-${a.studentId}`),
      date: String(
        a.attendanceDate ??
          a.date ??
          session?.sessionDate ??
          // last resort: when the mark was recorded, which is at least a real date
          String(a.checkInTime ?? a.createdAt ?? "").split("T")[0] ??
          ""
      ),
      className:
        String(a.className ?? "") ||
        classById.get(String(a.classId ?? session?.classId ?? "")) ||
        "Class",
      status: String(a.status ?? "PRESENT") as AttendanceDisplayRecord["status"],
      notes: String(a.notes ?? ""),
    };
  });
}

export async function computeAttendanceRate(studentId: string): Promise<number> {
  const lms = await loadMySessionAttendance(studentId);
  if (lms.length > 0) {
    const present = lms.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;
    return Math.round((present / lms.length) * 100);
  }
  try {
    const stats = (await apiFetch(`/api/attendance/student/${studentId}/stats`)) as {
      attendanceRate?: number;
      present?: number;
      total?: number;
    };
    if (stats?.attendanceRate != null) {
      return Math.round(Number(stats.attendanceRate));
    }
    if (stats?.present != null && stats?.total != null && stats.total > 0) {
      return Math.round((Number(stats.present) / Number(stats.total)) * 100);
    }
  } catch {
    /* fall through */
  }
  const data = (await apiFetch(`/api/attendance?studentId=${studentId}`).catch(() => [])) as {
    status?: string;
  }[];
  if (!Array.isArray(data) || data.length === 0) return 0;
  const present = data.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;
  return Math.round((present / data.length) * 100);
}

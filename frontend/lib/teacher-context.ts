import { apiFetch } from "./api";
import { localDay } from "./local-time";

export type TeacherRow = {
  id: string;
  userId?: string;
  centerId?: string;
  teacherCode?: string;
};

/** Resolves {@code teachers.id} for the logged-in teacher/TA (JWT user). */
export async function resolveMyTeacherId(): Promise<string | null> {
  try {
    const me = (await apiFetch("/api/teachers/me")) as TeacherRow | null;
    return me?.id ?? null;
  } catch {
    return null;
  }
}

export function formatClassSchedule(c: {
  scheduleDays?: string;
  scheduleTimeStart?: string;
  scheduleTimeEnd?: string;
  schedule?: string;
}): string {
  if (c.schedule) return c.schedule;
  const days = c.scheduleDays || "";
  const start = c.scheduleTimeStart ? String(c.scheduleTimeStart).slice(0, 5) : "";
  const end = c.scheduleTimeEnd ? String(c.scheduleTimeEnd).slice(0, 5) : "";
  if (days && start && end) return `${days} ${start}–${end}`;
  if (days) return days;
  return "Schedule TBD";
}

export function isClassActive(status: string): boolean {
  return status === "OPEN" || status === "ACTIVE";
}

export async function loadScopedClasses(
  scope: "teacher" | "ta",
  entityId: string
): Promise<ReturnType<typeof mapClassFromApi>[]> {
  const param = scope === "teacher" ? `teacherId=${entityId}` : `taId=${entityId}`;
  const [classesRaw, programsRaw] = await Promise.all([
    apiFetch(`/api/classes?${param}`, {}, { silent: true }).catch(() => []),
    apiFetch("/api/programs/active", {}, { silent: true }).catch(() => []),
  ]);
  const classesArr = Array.isArray(classesRaw) ? classesRaw : [];
  const programsArr = Array.isArray(programsRaw) ? programsRaw : [];
  const programById = new Map(
    programsArr.map((p: { id: string; name?: string; programName?: string }) => [
      String(p.id),
      p.name || p.programName || "",
    ])
  );

  return Promise.all(
    classesArr.map(async (c: Record<string, unknown>) => {
      const enrollments = (await apiFetch(`/api/enrollments?classId=${c.id}`, {}, { silent: true }).catch(() => [])) as {
        studentId?: string;
      }[];
      // Count DISTINCT students — duplicate enrollment rows shouldn't inflate the class size.
      const count = Array.isArray(enrollments)
        ? new Set(enrollments.map((e) => e.studentId).filter(Boolean)).size
        : 0;
      return mapClassFromApi(c, {
        enrollmentCount: count,
        programName: programById.get(String(c.programId)) || "",
      });
    })
  );
}

export type ClassSessionRow = {
  id: string;
  classId?: string;
  sessionDate: string;
  startTime?: string;
  endTime?: string;
  topic?: string;
  status: string;
  teacherId?: string;
};

/**
 * Normalises a time from the API ("18:00", "18:00:00" or Jackson's [18, 0]) to "HH:mm:ss".
 * Returns undefined when there is no usable time — callers must not substitute one.
 */
export function toApiTime(value: unknown): string | undefined {
  if (Array.isArray(value) && value.length >= 2) {
    const [h, m, sec = 0] = value.map((n) => Number(n));
    if ([h, m, sec].some((n) => !Number.isInteger(n) || n < 0)) return undefined;
    if (h > 23 || m > 59 || sec > 59) return undefined;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(h)}:${pad(m)}:${pad(sec)}`;
  }
  if (typeof value !== "string") return undefined;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(value.trim());
  if (!match) return undefined;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const sec = Number(match[3] ?? "0");
  if (h > 23 || m > 59 || sec > 59) return undefined;
  return `${String(h).padStart(2, "0")}:${match[2]}:${match[3] ?? "00"}`;
}

/**
 * Read-only lookup of the session for a class on a date. Returns null when none exists; never
 * creates one. A failed lookup throws, so a caller can not mistake "could not check" for
 * "no session" and create a duplicate.
 */
export async function findClassSession(
  classId: string,
  sessionDate: string
): Promise<ClassSessionRow | null> {
  const existing = await apiFetch(`/api/class-sessions/class/${classId}/date/${sessionDate}`);
  const list = Array.isArray(existing) ? (existing as ClassSessionRow[]) : [];
  return list.length > 0 ? list[0] : null;
}

/**
 * Returns the session for a class on a date, creating it when there is none. Call this only
 * when the user is actually recording something (saving attendance) — not to render a page.
 *
 * A new session carries the class's own start/end time: pass them in `times` when the caller
 * has the class record, otherwise they are left out and the backend takes them from the class
 * (and rejects the request if the class has none). No time is ever made up here, because a
 * completed session's times become the hours the teacher is paid for.
 */
export async function ensureClassSession(
  classId: string,
  sessionDate: string,
  teacherId?: string,
  times?: { startTime?: unknown; endTime?: unknown }
): Promise<ClassSessionRow> {
  const found = await findClassSession(classId, sessionDate);
  if (found) return found;

  const startTime = toApiTime(times?.startTime);
  const endTime = toApiTime(times?.endTime);
  const created = (await apiFetch("/api/class-sessions", {
    method: "POST",
    body: JSON.stringify({
      classId,
      sessionDate,
      ...(startTime && endTime ? { startTime, endTime } : {}),
      topic: `Session ${sessionDate}`,
      status: "SCHEDULED",
      teacherId: teacherId || undefined,
    }),
  })) as ClassSessionRow;
  return created;
}

export async function loadSessionAttendanceMarks(
  sessionId: string,
  studentIds: string[]
): Promise<Record<string, string>> {
  const marks: Record<string, string> = {};
  for (const id of studentIds) {
    marks[id] = "PRESENT";
  }
  const existing = (await apiFetch(`/api/session-attendance/session/${sessionId}`).catch(
    () => []
  )) as { studentId?: string; status?: string }[];
  if (Array.isArray(existing)) {
    for (const row of existing) {
      if (row.studentId) {
        marks[row.studentId] = row.status || "PRESENT";
      }
    }
  }
  return marks;
}

export async function saveSessionAttendance(
  session: ClassSessionRow,
  _classId: string,
  records: { studentId: string; status: string; notes?: string }[],
  markComplete: boolean
): Promise<void> {
  const payload = records.map((r) => ({
    sessionId: session.id,
    studentId: r.studentId,
    status: r.status,
    // Per-student note (SessionAttendance.notes). Only sent when the caller supplies one, so
    // callers that do not collect notes never overwrite what is stored.
    ...(r.notes !== undefined ? { notes: r.notes } : {}),
  }));
  await apiFetch("/api/session-attendance/bulk", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (markComplete) {
    await apiFetch(`/api/class-sessions/${session.id}`, {
      method: "PUT",
      // Only the status changes. The backend keeps every field that is not sent, so the
      // session's own times and topic stay as recorded (they used to be overwritten with a
      // made-up 09:00–10:30 whenever they were missing here).
      body: JSON.stringify({ status: "COMPLETED" }),
    });
  }
}

export async function countStudentsInClasses(classIds: string[]): Promise<number> {
  if (classIds.length === 0) return 0;
  const counts = await Promise.all(
    classIds.map(async (id) => {
      const enrollments = (await apiFetch(`/api/enrollments?classId=${id}`).catch(() => [])) as unknown[];
      return Array.isArray(enrollments) ? enrollments.length : 0;
    })
  );
  return counts.reduce((a, b) => a + b, 0);
}

export async function countTodaySessionsForClasses(classIds: string[]): Promise<number> {
  if (classIds.length === 0) return 0;
  const today = localDay();
  const lists = await Promise.all(
    classIds.map((id) =>
      apiFetch(`/api/class-sessions?classId=${id}`).catch(() => [])
    )
  );
  return lists
    .flat()
    .filter((s): s is { sessionDate?: string } => !!s && typeof s === "object")
    .filter((s) => String(s.sessionDate || "").startsWith(today)).length;
}

export type RosterStudent = {
  id: string;
  fullname: string;
  studentCode: string;
  email: string;
  phone: string;
  status: string;
  classId: string;
  className: string;
  /** students.parent_id — the legacy single-parent link (a parent USER id), when set. */
  parentId?: string;
  /** students.parent_name — the parent's name as typed on the student record, when set. */
  parentName?: string;
};

/** Unique students enrolled across the given classes (for teacher/TA roster views). */
export async function loadRosterStudentsForClasses(
  classes: { id: string; className: string }[]
): Promise<RosterStudent[]> {
  const byId = new Map<string, RosterStudent>();
  for (const cls of classes) {
    const enrollments = (await apiFetch(`/api/enrollments?classId=${cls.id}`).catch(() => [])) as {
      studentId?: string;
    }[];
    if (!Array.isArray(enrollments)) continue;
    for (const e of enrollments) {
      const sid = e.studentId ? String(e.studentId) : "";
      if (!sid || byId.has(sid)) continue;
      const s = (await apiFetch(`/api/students/${sid}`).catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!s?.id) continue;
      byId.set(sid, {
        id: String(s.id),
        fullname: String(s.fullname ?? s.fullName ?? "Unknown"),
        studentCode: String(s.studentCode ?? s.student_code ?? ""),
        email: String(s.email ?? ""),
        phone: String(s.phone ?? ""),
        status: String(s.status ?? "ACTIVE"),
        classId: cls.id,
        className: cls.className,
        parentId: s.parentId ? String(s.parentId) : undefined,
        parentName: s.parentName ? String(s.parentName).trim() || undefined : undefined,
      });
    }
  }
  return Array.from(byId.values());
}

export type ParentContact = {
  /** auth user id of the parent (for messaging) */
  id: string;
  name: string;
  childName: string;
  className?: string;
};

/**
 * Parents of the students the logged-in teacher teaches, keyed by parent auth user id
 * (the id used for chat). Walks: my teacher id → my classes → enrolled students →
 * each student's linked parent(s) → the parent's user profile.
 */
export async function loadParentsForTeacher(): Promise<ParentContact[]> {
  const teacherId = await resolveMyTeacherId();
  if (!teacherId) return [];
  const classes = await loadScopedClasses("teacher", teacherId);
  const roster = await loadRosterStudentsForClasses(
    classes.map((c) => ({ id: c.id, className: c.className }))
  );

  const byParentId = new Map<string, ParentContact>();
  for (const student of roster) {
    const links = (await apiFetch(`/api/student-parents/student/${student.id}`).catch(
      () => []
    )) as { parentId?: string }[];
    if (!Array.isArray(links)) continue;
    for (const link of links) {
      const pid = link.parentId ? String(link.parentId) : "";
      if (!pid || byParentId.has(pid)) continue;
      const user = (await apiFetch(`/api/users/${pid}`).catch(() => null)) as {
        fullname?: string;
        name?: string;
        email?: string;
      } | null;
      byParentId.set(pid, {
        id: pid,
        // The user lookup is refused (403) when the parent's account is not in the teacher's
        // centre, so every such parent used to read just "Parent" and could not be told apart.
        // Fall back to the name on the student record, then to whose parent this is.
        name:
          user?.fullname ||
          user?.name ||
          user?.email?.split("@")[0] ||
          (student.parentId === pid && student.parentName ? student.parentName : "") ||
          `Parent of ${student.fullname}`,
        childName: student.fullname,
        className: student.className,
      });
    }
  }
  return Array.from(byParentId.values());
}

export function mapClassFromApi(
  c: Record<string, unknown>,
  options?: { enrollmentCount?: number; programName?: string; teacherName?: string }
) {
  return {
    id: String(c.id),
    name: String(c.name ?? ""),
    className: String(c.name ?? ""),
    programId: c.programId ? String(c.programId) : "",
    programName: options?.programName || String(c.programName ?? ""),
    teacherId: c.teacherId ? String(c.teacherId) : "",
    assistantTeacherId: c.assistantTeacherId ? String(c.assistantTeacherId) : "",
    teacherName: options?.teacherName || "",
    schedule: formatClassSchedule(c as Parameters<typeof formatClassSchedule>[0]),
    room: c.room ? String(c.room) : "",
    startDate: c.startDate ? String(c.startDate) : "",
    endDate: c.endDate ? String(c.endDate) : "",
    capacity: Number(c.maxStudents ?? c.capacity ?? 15),
    enrolledCount: options?.enrollmentCount ?? Number(c.currentEnrollment ?? c.enrolledCount ?? 0),
    status: String(c.status ?? "OPEN"),
    scheduleTimeStart: c.scheduleTimeStart,
    scheduleTimeEnd: c.scheduleTimeEnd,
    scheduleDays: c.scheduleDays,
  };
}

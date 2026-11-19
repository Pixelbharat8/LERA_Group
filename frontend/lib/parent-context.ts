import { apiFetch } from "./api";
import { getAuthUserIdFromCookie } from "./auth-context";

export { getAuthUserIdFromCookie };
import { computeAttendanceRate, loadMySessionAttendance } from "./student-context";

export { loadMySessionAttendance };

export type ParentProfileRow = {
  id: string;
  userId: string;
  occupation?: string;
  company?: string;
  educationLevel?: string;
  /** email | phone | sms | whatsapp */
  preferredContactMethod?: string;
  preferredLanguage?: string;
};

export type ParentChildRow = {
  id: string;
  fullname?: string;
  studentCode?: string;
  centerId?: string;
  centerName?: string;
  status?: string;
  avatarUrl?: string;
  className?: string;
  /** The student's school grade/level as recorded on the student record, when there is one. */
  grade?: string;
};

/**
 * A parent only has a ParentProfile row if staff created one; the panel works without it by
 * falling back to the JWT user id (see resolveMyParentUserId), because student_parents is keyed
 * on the parent USER id, not the profile id. So a 404 here is normal, not an error.
 *
 * This used to retry /api/parents/self after /api/parents/me 404'd. Both paths are the SAME
 * handler — @GetMapping({"/self", "/me"}) — so the retry could never succeed, and every parent
 * page issued two guaranteed-failing requests on every load.
 */
export async function resolveMyParentProfile(): Promise<ParentProfileRow | null> {
  try {
    return (await apiFetch("/api/parents/me")) as ParentProfileRow;
  } catch {
    return null;
  }
}

export async function resolveMyParentUserId(): Promise<string | null> {
  const profile = await resolveMyParentProfile();
  if (profile?.userId) return String(profile.userId);
  return getAuthUserIdFromCookie();
}

/** Children linked to the logged-in parent (scoped, no global student list). */
export async function loadMyChildren(): Promise<ParentChildRow[]> {
  const userId = await resolveMyParentUserId();
  if (!userId) return [];
  const data = await apiFetch(`/api/parents/${userId}/children`).catch(() => []);
  const base = Array.isArray(data) ? (data as ParentChildRow[]) : [];
  return Promise.all(
    base.map(async (child) => {
      const student = (await apiFetch(`/api/students/${child.id}`).catch(() => null)) as {
        centerId?: string;
        grade?: string;
      } | null;
      const centerId = student?.centerId ? String(student.centerId) : child.centerId;
      let centerName = child.centerName;
      if (centerId && !centerName) {
        const center = (await apiFetch(`/api/centers/${centerId}`).catch(() => null)) as {
          name?: string;
        } | null;
        centerName = center?.name;
      }
      const history = (await apiFetch(`/api/students/${child.id}/class-history`).catch(() => [])) as {
        className?: string;
      }[];
      const className =
        child.className ||
        (Array.isArray(history) && history.length > 0 ? history[0].className : undefined);
      return { ...child, centerId, centerName, className, grade: student?.grade || child.grade };
    })
  );
}

export type ChildTeacherContact = {
  /** The teacher's auth user id — what messaging and meeting requests address. */
  id: string;
  fullname: string;
  /**
   * Not available to parents. The only teacher record a parent may read is the deliberately
   * minimal contact card (name + user id + photo); a teacher's email and phone are staff-only.
   * Kept optional so callers render nothing rather than an empty row — parents reach a teacher
   * through in-app messages.
   */
  email?: string;
  phone?: string;
  className?: string;
};

/** Lead teachers for classes the child is enrolled in (auth user ids for messaging). */
export async function loadTeachersForChild(studentId: string): Promise<ChildTeacherContact[]> {
  const enrollments = (await apiFetch(`/api/enrollments?studentId=${studentId}`).catch(() => [])) as {
    classId?: string;
  }[];
  if (!Array.isArray(enrollments)) return [];

  const byUserId = new Map<string, ChildTeacherContact>();
  for (const e of enrollments) {
    if (!e.classId) continue;
    const cls = (await apiFetch(`/api/classes/${e.classId}`).catch(() => null)) as {
      name?: string;
      teacherId?: string;
    } | null;
    if (!cls?.teacherId) continue;
    try {
      // Safe contact projection (name + auth user id) — parents/students are not
      // allowed the full teacher entity (salary/PII), so use /contact, not /{id}.
      const teacher = (await apiFetch(`/api/teachers/${cls.teacherId}/contact`, {}, { silent: true }).catch(
        () => null
      )) as { userId?: string; fullname?: string; displayNameVi?: string } | null;
      if (!teacher?.userId) continue;
      // The contact card already carries the teacher's display name. This used to follow up
      // with GET /api/users/{id} for email/phone, which is (correctly) 403 for a parent — one
      // failed request per teacher, and a contact card with an empty email row.
      byUserId.set(String(teacher.userId), {
        id: String(teacher.userId),
        fullname: teacher.fullname || teacher.displayNameVi || "Teacher",
        className: cls.name,
      });
    } catch {
      /* skip inaccessible teacher profile */
    }
  }
  return Array.from(byUserId.values());
}

export async function computeMyChildrenAvgAttendance(): Promise<number> {
  const children = await loadMyChildren();
  if (children.length === 0) return 0;
  const rates = await Promise.all(children.map((c) => computeAttendanceRate(c.id)));
  return Math.round(rates.reduce((a, b) => a + b, 0) / rates.length);
}

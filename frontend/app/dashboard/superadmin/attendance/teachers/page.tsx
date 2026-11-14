"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../../lib/api";

/**
 * Teacher attendance — READ-ONLY view of what teachers punched themselves.
 *
 * There is no separate staff-attendance store. A staff member's own check-in
 * (Staff → Attendance → POST /api/attendance/mark → AttendanceService.markSelfAttendance)
 * is saved in attendance_records with student_id = marked_by = the staff member's USER id.
 * Those rows are readable per user at GET /api/attendance/student/{userId}; there is no
 * endpoint for an admin to mark attendance on a staff member's behalf.
 *
 * This page used to GET /api/attendance?date= (the student list; `date` is ignored) and POST
 * /api/attendance with a `userId` the entity does not have, so nothing listed and every mark
 * failed. It now only shows the self-marked rows and does not offer marking.
 */

interface SelfPunch {
  id: string;
  day: string; // yyyy-mm-dd of the punch (server local date)
  checkInTime: string | null;
  checkOutTime: string | null;
  status: string;
  notes: string;
}

interface TeacherAttendance {
  id: string;
  teacherId: string;
  teacherName: string;
  date: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  status: string;
  notes: string;
}

interface TeacherRow {
  id: string;
  name: string;
  /** null = this teacher's records could not be read (e.g. outside the caller's centre). */
  punches: SelfPunch[] | null;
}

/** yyyy-mm-dd of the LOCAL calendar day (toISOString() is UTC and is a day behind in UTC+7 mornings). */
const localDateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The API returns zone-less LocalDateTime strings ("2026-11-14T08:05:00"); read them as written. */
const dayOf = (v: unknown): string => (typeof v === "string" && v.length >= 10 ? v.substring(0, 10) : "");
const timeOf = (v: string | null): string => (v && v.length >= 16 ? v.substring(11, 16) : "-");

export default function TeacherAttendancePage() {
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedDate, setSelectedDate] = useState(localDateStr(new Date()));
  const [filterStatus, setFilterStatus] = useState("all");

  useEffect(() => {
    fetchAttendance();
  }, []);

  const fetchAttendance = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const users: any = await apiFetch("/api/users");
      const userList: any[] = Array.isArray(users) ? users : Array.isArray(users?.content) ? users.content : [];
      const teacherUsers = userList.filter((u: any) => String(u.roleName || "").toUpperCase() === "TEACHER");

      // One read per teacher (no bulk staff endpoint exists), a few at a time.
      const rows: TeacherRow[] = [];
      const CHUNK = 6;
      for (let i = 0; i < teacherUsers.length; i += CHUNK) {
        const part = await Promise.all(
          teacherUsers.slice(i, i + CHUNK).map(async (t: any): Promise<TeacherRow> => {
            const id = String(t.id);
            const name = t.fullname || t.email || id;
            try {
              const data: any = await apiFetch(`/api/attendance/student/${encodeURIComponent(id)}`, {}, { silent: true });
              const list: any[] = Array.isArray(data) ? data : [];
              const punches = list
                // Self-marked rows only: marked by the teacher themself.
                .filter((a) => a && String(a.studentId) === id && String(a.markedBy) === id)
                .map((a): SelfPunch => ({
                  id: String(a.id),
                  day: dayOf(a.checkInTime) || dayOf(a.createdAt),
                  checkInTime: typeof a.checkInTime === "string" ? a.checkInTime : null,
                  checkOutTime: typeof a.checkOutTime === "string" ? a.checkOutTime : null,
                  status: String(a.status || "").toUpperCase(),
                  notes: typeof a.notes === "string" ? a.notes : "",
                }));
              return { id, name, punches };
            } catch {
              return { id, name, punches: null };
            }
          })
        );
        rows.push(...part);
      }
      setTeachers(rows);
    } catch (err: any) {
      console.error("Error fetching teacher attendance:", err);
      setTeachers([]);
      setLoadError(err?.message || "Could not load the teacher list.");
    } finally {
      setLoading(false);
    }
  };

  // One row per teacher for the selected day, from their own punches. A teacher with no punch
  // is "NOT_MARKED" — that is not the same as absent, and is not shown as such.
  const attendance: TeacherAttendance[] = teachers.map((t) => {
    const record = t.punches?.find((p) => p.day === selectedDate);
    return {
      id: record?.id || t.id,
      teacherId: t.id,
      teacherName: t.name,
      date: selectedDate,
      checkInTime: record?.checkInTime ?? null,
      checkOutTime: record?.checkOutTime ?? null,
      status: t.punches === null ? "UNAVAILABLE" : record ? record.status || "PRESENT" : "NOT_MARKED",
      notes: record?.notes || "",
    };
  });

  const filteredAttendance = attendance.filter(a => 
    filterStatus === "all" || a.status === filterStatus
  );

  const getStatusColor = (status: string) => {
    switch (status) {
      case "COMPLETED":
      case "PRESENT":
        return "bg-green-100 text-green-800";
      case "ABSENT":
        return "bg-red-100 text-red-800";
      case "LATE":
        return "bg-yellow-100 text-yellow-800";
      case "CANCELLED":
        return "bg-gray-100 text-gray-800";
      case "NOT_MARKED":
      case "UNAVAILABLE":
        return "bg-gray-100 text-gray-600";
      default:
        return "bg-blue-100 text-blue-800";
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
            <Link href="/dashboard/superadmin" className="hover:text-blue-600">Dashboard</Link>
            <span>/</span>
            <span>Attendance</span>
            <span>/</span>
            <span className="text-gray-900">Teacher Attendance</span>
          </div>
          <h1 className="text-3xl font-bold text-gray-900">👨‍🏫 Teacher Attendance</h1>
          <p className="text-gray-500">Teachers&apos; own daily check-ins (read-only)</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl shadow-sm p-6">
        <div className="flex flex-wrap gap-4 items-center">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Select Date</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Filter by Status</label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
            >
              <option value="all">All Status</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="LATE">Late</option>
              <option value="NOT_MARKED">No check-in</option>
            </select>
          </div>

          <div className="flex-1"></div>

          <button
            onClick={() => fetchAttendance()}
            className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
          >
            ↻ Refresh
          </button>
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-900">
        Staff attendance is <strong>self-marked</strong>: each teacher checks in and out from{" "}
        <strong>Staff → Attendance</strong>. There is no way for an admin to mark or change a teacher&apos;s
        attendance, so this page only shows what teachers recorded themselves. &quot;No check-in&quot; means
        nothing was recorded for that day — it does not mean the teacher was absent.
      </div>

      {loadError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{loadError}</div>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="bg-white rounded-xl shadow-sm p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-100 rounded-lg flex items-center justify-center text-2xl">👥</div>
            <div>
              <p className="text-2xl font-bold text-gray-900">{attendance.length}</p>
              <p className="text-sm text-gray-500">Teachers</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center text-2xl">✅</div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {attendance.filter(a => a.status === "COMPLETED" || a.status === "PRESENT").length}
              </p>
              <p className="text-sm text-gray-500">Present</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-gray-100 rounded-lg flex items-center justify-center text-2xl">➖</div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {attendance.filter(a => a.status === "NOT_MARKED").length}
              </p>
              <p className="text-sm text-gray-500">No check-in</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-yellow-100 rounded-lg flex items-center justify-center text-2xl">⏰</div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {attendance.filter(a => a.status === "LATE").length}
              </p>
              <p className="text-sm text-gray-500">Late</p>
            </div>
          </div>
        </div>
      </div>

      {/* Attendance Table */}
      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h2 className="text-lg font-bold text-gray-900">Self-marked check-ins - {selectedDate}</h2>
        </div>
        
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Teacher</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Check In</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Check Out</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Notes</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredAttendance.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-gray-500">
                      {attendance.length === 0 ? "No teachers found." : `No teachers match this filter for ${selectedDate}.`}
                      <div className="mt-4">
                        <button
                          onClick={() => fetchAttendance()}
                          className="text-blue-600 hover:text-blue-800 font-medium"
                        >
                          ↻ Refresh
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredAttendance.map((record) => (
                    <tr key={record.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-bold">
                            {(record.teacherName || "?").charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium text-gray-900">{record.teacherName}</p>
                            <p className="text-xs text-gray-500">{record.teacherId.substring(0, 8)}...</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-gray-500">{record.date}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-gray-500">
                        {timeOf(record.checkInTime)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-gray-500">
                        {timeOf(record.checkOutTime)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`px-2 py-1 text-xs rounded-full ${getStatusColor(record.status)}`}>
                          {record.status === "NOT_MARKED" ? "No check-in" : record.status === "UNAVAILABLE" ? "Could not load" : record.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-500">{record.notes || "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

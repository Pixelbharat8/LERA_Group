"use client";

import { useState, useEffect } from "react";
import Cookies from "js-cookie";
import { apiFetch } from "../../../../lib/api";

// Backend statuses are upper case (AttendanceRecord.status).
type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

interface AttendanceRecord {
  id: string;
  studentName?: string;
  sessionId?: string;
  status: AttendanceStatus;
  checkInTime?: string;
  checkOutTime?: string;
  createdAt?: string;
  notes?: string;
}

interface ClassOption {
  id: string;
  name: string;
}

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
  LATE: "Late",
  EXCUSED: "Excused",
};

// Rows written before the backend normalised case may still be lower case.
const normStatus = (s: unknown): AttendanceStatus =>
  String(s ?? "").toUpperCase() as AttendanceStatus;

// The record has no date column of its own: the day it belongs to is its check-in
// (or, failing that, when it was marked).
const recordDate = (r: AttendanceRecord) => (r.checkInTime || r.createdAt || "").slice(0, 10);
const timeOf = (iso?: string) => (iso && iso.length >= 16 ? iso.slice(11, 16) : "");

export default function CenterAdminAttendance() {
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedClass, setSelectedClass] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [classes, setClasses] = useState<ClassOption[]>([]);
  // attendance record id -> class id, from the per-class attendance lists.
  const [classByRecord, setClassByRecord] = useState<Record<string, string>>({});

  useEffect(() => {
    fetchAttendance();
  }, []);

  const fetchAttendance = async () => {
    setLoading(true);
    try {
      let centerId = "";
      const userData = Cookies.get("userData");
      if (userData) {
        try {
          const parsed = JSON.parse(userData);
          if (parsed?.centerId) centerId = String(parsed.centerId);
        } catch {
          /* ignore */
        }
      }
      if (!centerId) {
        setAttendance([]);
        return;
      }
      // The centre list ignores date/class params, so load it once and filter here.
      const [data, classData] = await Promise.all([
        apiFetch(`/api/attendance?centerId=${encodeURIComponent(centerId)}`),
        apiFetch(`/api/classes?centerId=${encodeURIComponent(centerId)}`).catch(() => []),
      ]);
      const rows: any[] = Array.isArray(data) ? data : (data?.content || []);
      setAttendance(rows.map((r) => ({ ...r, status: normStatus(r.status) })));

      const classList: ClassOption[] = (Array.isArray(classData) ? classData : (classData?.content || []))
        .filter((c: any) => c?.id)
        .map((c: any) => ({ id: String(c.id), name: c.name || "" }));
      setClasses(classList);

      // A record only carries its sessionId; the backend resolves session -> class for
      // ?classId=, so ask per class which records belong to it.
      const perClass = await Promise.all(
        classList.map((c) =>
          apiFetch(`/api/attendance?classId=${encodeURIComponent(c.id)}`)
            .then((list: any) => ({ id: c.id, list: Array.isArray(list) ? list : (list?.content || []) }))
            .catch(() => ({ id: c.id, list: [] as any[] }))
        )
      );
      const map: Record<string, string> = {};
      perClass.forEach(({ id, list }) => list.forEach((r: any) => { if (r?.id) map[String(r.id)] = id; }));
      setClassByRecord(map);
    } catch (error) {
      console.error("Failed to fetch attendance:", error);
      setAttendance([]);
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (id: string, newStatus: AttendanceRecord["status"]) => {
    const prevStatus = attendance.find(r => r.id === id)?.status;
    // Optimistic update, then persist to the real endpoint; revert on failure.
    setAttendance(prev =>
      prev.map(record =>
        record.id === id ? { ...record, status: newStatus } : record
      )
    );
    try {
      await apiFetch(`/api/attendance/${id}`, {
        method: "PUT",
        body: JSON.stringify({ status: newStatus }),
      });
    } catch (err: any) {
      // Roll back the optimistic change and surface the error.
      setAttendance(prev =>
        prev.map(record =>
          record.id === id ? { ...record, status: prevStatus ?? record.status } : record
        )
      );
      alert(err?.message || "Failed to update attendance status");
    }
  };

  const classNameById = new Map(classes.map((c) => [c.id, c.name]));

  // Date and class are applied here (tiles follow the same filters as the table).
  const scopedAttendance = attendance.filter(record =>
    recordDate(record) === selectedDate &&
    (selectedClass === "all" || classByRecord[record.id] === selectedClass)
  );

  const filteredAttendance = scopedAttendance.filter(record =>
    (record.studentName ?? "").toLowerCase().includes(searchTerm.toLowerCase())
  );

  const stats = {
    present: scopedAttendance.filter(r => r.status === "PRESENT").length,
    absent: scopedAttendance.filter(r => r.status === "ABSENT").length,
    late: scopedAttendance.filter(r => r.status === "LATE").length,
    excused: scopedAttendance.filter(r => r.status === "EXCUSED").length,
  };

  const getStatusBadge = (status: AttendanceRecord["status"]) => {
    const styles: Record<AttendanceStatus, string> = {
      PRESENT: "bg-green-100 text-green-800",
      ABSENT: "bg-red-100 text-red-800",
      LATE: "bg-yellow-100 text-yellow-800",
      EXCUSED: "bg-blue-100 text-blue-800",
    };
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-medium ${styles[status] || "bg-gray-100 text-gray-800"}`}>
        {STATUS_LABELS[status] || status || "—"}
      </span>
    );
  };

  return (
    <div className="p-6">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900">Attendance Management</h1>
        <p className="text-gray-600 mt-2">Track and manage student attendance for your center</p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-green-50 rounded-lg p-4 border border-green-200">
          <div className="text-2xl font-bold text-green-600">{stats.present}</div>
          <div className="text-sm text-green-700">Present</div>
        </div>
        <div className="bg-red-50 rounded-lg p-4 border border-red-200">
          <div className="text-2xl font-bold text-red-600">{stats.absent}</div>
          <div className="text-sm text-red-700">Absent</div>
        </div>
        <div className="bg-yellow-50 rounded-lg p-4 border border-yellow-200">
          <div className="text-2xl font-bold text-yellow-600">{stats.late}</div>
          <div className="text-sm text-yellow-700">Late</div>
        </div>
        <div className="bg-blue-50 rounded-lg p-4 border border-blue-200">
          <div className="text-2xl font-bold text-blue-600">{stats.excused}</div>
          <div className="text-sm text-blue-700">Excused</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg shadow p-4 mb-6">
        <div className="flex flex-wrap gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Class</label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-2"
            >
              <option value="all">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name || c.id}</option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label className="block text-sm font-medium text-gray-700 mb-1">Search</label>
            <input
              type="text"
              placeholder="Search by student name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2"
            />
          </div>
          <div className="flex items-end">
            <button
              onClick={fetchAttendance}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700"
            >
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Attendance Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Student</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Class</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Check In</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Check Out</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Notes</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-6 py-4 text-center text-gray-500">Loading...</td>
              </tr>
            ) : filteredAttendance.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-4 text-center text-gray-500">No attendance records found</td>
              </tr>
            ) : (
              filteredAttendance.map((record) => (
                <tr key={record.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="font-medium text-gray-900">{record.studentName || "—"}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-gray-500">{classNameById.get(classByRecord[record.id]) || "—"}</td>
                  <td className="px-6 py-4 whitespace-nowrap">{getStatusBadge(record.status)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-gray-500">{timeOf(record.checkInTime) || "-"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-gray-500">{timeOf(record.checkOutTime) || "-"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-gray-500">{record.notes || "-"}</td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <select
                      value={record.status}
                      onChange={(e) => updateStatus(record.id, e.target.value as AttendanceRecord["status"])}
                      className="text-sm border border-gray-300 rounded px-2 py-1"
                    >
                      <option value="PRESENT">Present</option>
                      <option value="ABSENT">Absent</option>
                      <option value="LATE">Late</option>
                      <option value="EXCUSED">Excused</option>
                    </select>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

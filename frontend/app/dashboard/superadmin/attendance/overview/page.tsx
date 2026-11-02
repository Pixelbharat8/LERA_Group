"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../../lib/api";

// This page used to present itself as a STAFF attendance dashboard, but /api/attendance only
// carries STUDENT session-attendance (there is no staff daily-attendance dataset in the platform).
// It read a.date / a.userId / a.userRole / a.approvalStatus — none of which exist on a record — so
// every figure came out 0 / "Unknown". It is now wired to the real attendance endpoints:
//   GET /api/attendance/summary[?centerId]  -> { totalCount, presentCount, absentCount, otherCount,
//                                                attendanceRate, items:[{date,present,absent,rate}] }
//   GET /api/attendance?size=...            -> page of real AttendanceRecord rows
//   GET /api/students                       -> studentId -> fullname (org-wide list omits names)

interface Center {
  id: string;
  name: string;
  location?: string;
}

interface SummaryItem {
  date: string;
  className: string;
  present: number;
  absent: number;
  rate: number;
}

interface AttendanceSummary {
  totalCount: number;
  presentCount: number;
  absentCount: number;
  otherCount: number;
  attendanceRate: number;
  items: SummaryItem[];
}

interface CenterStat {
  id: string;
  name: string;
  total: number;
  present: number;
  absent: number;
  rate: number;
}

interface RecordRow {
  id: string;
  studentName: string;
  status: string;
  centerName: string;
  date: string;
  checkInTime?: string;
  checkOutTime?: string;
}

export default function AttendanceOverviewPage() {
  const [centers, setCenters] = useState<Center[]>([]);
  const [selectedCenter, setSelectedCenter] = useState<string>("all");
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [centerStats, setCenterStats] = useState<CenterStat[]>([]);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<"trend" | "centers" | "recent">("trend");

  // Centers + per-centre breakdown load once (the breakdown is always org-wide).
  useEffect(() => {
    fetchCentersAndBreakdown();
  }, []);

  // Summary cards + recent list re-scope when the centre filter changes.
  useEffect(() => {
    fetchScoped();
  }, [selectedCenter]);

  const centerQuery = (base: string) =>
    selectedCenter === "all" ? base : `${base}${base.includes("?") ? "&" : "?"}centerId=${selectedCenter}`;

  const fetchCentersAndBreakdown = async () => {
    try {
      const centersData = await apiFetch("/api/centers").catch(() => []);
      const list: Center[] = Array.isArray(centersData)
        ? centersData.map((c: any) => ({ id: c.id, name: c.name, location: c.city || c.address }))
        : [];
      setCenters(list);

      // Real per-centre figures straight from the summary endpoint (no fabrication).
      const stats = await Promise.all(
        list.map(async (c) => {
          const s = (await apiFetch(`/api/attendance/summary?centerId=${c.id}`).catch(() => null)) as
            | AttendanceSummary
            | null;
          return {
            id: c.id,
            name: c.name,
            total: s?.totalCount ?? 0,
            present: s?.presentCount ?? 0,
            absent: s?.absentCount ?? 0,
            rate: s?.attendanceRate ?? 0,
          } as CenterStat;
        })
      );
      setCenterStats(stats);
    } catch {
      setCenters([]);
      setCenterStats([]);
    }
  };

  const fetchScoped = async () => {
    setLoading(true);
    try {
      const [summaryData, recordsData, studentsData] = await Promise.all([
        apiFetch(centerQuery("/api/attendance/summary")).catch(() => null),
        apiFetch(centerQuery("/api/attendance?size=200")).catch(() => null),
        apiFetch("/api/students").catch(() => []),
      ]);

      setSummary(
        summaryData && typeof summaryData === "object"
          ? {
              totalCount: summaryData.totalCount ?? 0,
              presentCount: summaryData.presentCount ?? 0,
              absentCount: summaryData.absentCount ?? 0,
              otherCount: summaryData.otherCount ?? 0,
              attendanceRate: summaryData.attendanceRate ?? 0,
              items: Array.isArray(summaryData.items) ? summaryData.items : [],
            }
          : null
      );

      const nameById = new Map<string, string>(
        (Array.isArray(studentsData) ? studentsData : []).map((s: any) => [String(s.id), s.fullname || s.studentCode])
      );
      const centerById = new Map<string, string>(centers.map((c) => [String(c.id), c.name]));
      // /api/attendance is paged org-wide ({content:[...]}) but a plain array when centre-scoped.
      const rows: any[] = Array.isArray(recordsData)
        ? recordsData
        : Array.isArray(recordsData?.content)
          ? recordsData.content
          : [];
      setRecords(
        rows.map((r: any) => ({
          id: r.id,
          studentName: r.studentName || nameById.get(String(r.studentId)) || "—",
          status: r.status || "PRESENT",
          centerName: centerById.get(String(r.centerId)) || "—",
          date: r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—",
          checkInTime: r.checkInTime,
          checkOutTime: r.checkOutTime,
        }))
      );
    } catch {
      setSummary(null);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch ((status || "").toUpperCase()) {
      case "PRESENT":
      case "CHECKED_IN":
        return "bg-green-100 text-green-700";
      case "ABSENT":
        return "bg-red-100 text-red-700";
      case "LATE":
        return "bg-orange-100 text-orange-700";
      case "EXCUSED":
      case "LEAVE":
        return "bg-blue-100 text-blue-700";
      default:
        return "bg-gray-100 text-gray-700";
    }
  };

  // Honest guard: Math.max over an empty trend would be -Infinity.
  const maxTrendValue = useMemo(
    () => Math.max(1, ...(summary?.items || []).map((d) => d.present + d.absent)),
    [summary]
  );

  const hasAnyData = (summary?.totalCount ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
            <Link href="/dashboard/superadmin" className="hover:text-blue-600">Dashboard</Link>
            <span>/</span>
            <span className="text-gray-900">Attendance Overview</span>
          </div>
          <h1 className="text-3xl font-bold text-gray-900">📊 Attendance Overview</h1>
          <p className="text-gray-500">Student attendance across all centers</p>
        </div>
        <div className="flex gap-3">
          <select
            value={selectedCenter}
            onChange={(e) => setSelectedCenter(e.target.value)}
            className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Centers</option>
            {centers.map((center) => (
              <option key={center.id} value={center.id}>{center.name}</option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
        </div>
      ) : (
        <>
          {/* Summary Cards — real figures from /api/attendance/summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl shadow-sm p-5 border-l-4 border-purple-500">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center text-2xl">🗂️</div>
                <div>
                  <p className="text-2xl font-bold text-gray-900">{summary?.totalCount ?? 0}</p>
                  <p className="text-sm text-gray-500">Total Records</p>
                </div>
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm p-5 border-l-4 border-green-500">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center text-2xl">✅</div>
                <div>
                  <p className="text-2xl font-bold text-gray-900">{summary?.presentCount ?? 0}</p>
                  <p className="text-sm text-gray-500">Present</p>
                </div>
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm p-5 border-l-4 border-red-500">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center text-2xl">❌</div>
                <div>
                  <p className="text-2xl font-bold text-gray-900">{summary?.absentCount ?? 0}</p>
                  <p className="text-sm text-gray-500">Absent</p>
                </div>
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm p-5 border-l-4 border-blue-500">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-blue-100 rounded-lg flex items-center justify-center text-2xl">🧭</div>
                <div>
                  <p className="text-2xl font-bold text-gray-900">{summary?.otherCount ?? 0}</p>
                  <p className="text-sm text-gray-500">Late / Excused</p>
                </div>
              </div>
            </div>
          </div>

          {/* Attendance Rate Card */}
          <div className="bg-gradient-to-r from-blue-600 to-purple-600 rounded-xl shadow-lg p-6 text-white">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-medium opacity-90">Attendance Rate</h3>
                <p className="text-5xl font-bold mt-2">{summary?.attendanceRate ?? 0}%</p>
                <p className="opacity-75 mt-1">
                  {summary?.presentCount ?? 0} present out of {summary?.totalCount ?? 0} records
                </p>
              </div>
              <div className="flex gap-8">
                <div className="text-center">
                  <p className="text-3xl font-bold">{summary?.absentCount ?? 0}</p>
                  <p className="text-sm opacity-75">Absences</p>
                </div>
                <div className="text-center">
                  <p className="text-3xl font-bold">{centers.length}</p>
                  <p className="text-sm opacity-75">Active Centers</p>
                </div>
              </div>
            </div>
          </div>

          {!hasAnyData && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-6">
              <div className="flex items-start gap-4">
                <div className="text-4xl">📊</div>
                <div>
                  <h3 className="text-lg font-bold text-yellow-900">No Attendance Data Yet</h3>
                  <p className="text-yellow-800 mt-1">
                    Attendance records will appear here once teachers start marking student attendance
                    for their sessions. The figures above are read live from the database.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Tabs */}
          <div className="bg-white rounded-xl shadow-sm">
            <div className="border-b border-gray-200">
              <div className="flex">
                <button
                  onClick={() => setActiveView("trend")}
                  className={`px-6 py-4 font-medium text-sm border-b-2 transition-colors ${
                    activeView === "trend"
                      ? "border-blue-600 text-blue-600"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                  }`}
                >
                  📊 Daily Trend
                </button>
                <button
                  onClick={() => setActiveView("centers")}
                  className={`px-6 py-4 font-medium text-sm border-b-2 transition-colors ${
                    activeView === "centers"
                      ? "border-blue-600 text-blue-600"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                  }`}
                >
                  🏢 Center-wise ({centerStats.length})
                </button>
                <button
                  onClick={() => setActiveView("recent")}
                  className={`px-6 py-4 font-medium text-sm border-b-2 transition-colors ${
                    activeView === "recent"
                      ? "border-blue-600 text-blue-600"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                  }`}
                >
                  🧾 Recent Records ({records.length})
                </button>
              </div>
            </div>

            <div className="p-6">
              {activeView === "trend" && (
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">Attendance by Day</h3>
                  {(summary?.items?.length ?? 0) === 0 ? (
                    <div className="text-center py-12 text-gray-500">No attendance recorded yet.</div>
                  ) : (
                    <div className="space-y-4">
                      {summary!.items.map((day, index) => (
                        <div key={index} className="flex items-center gap-4">
                          <span className="w-28 text-sm font-medium text-gray-600">{day.date}</span>
                          <div className="flex-1 flex gap-1 h-8">
                            <div
                              className="bg-green-500 rounded-l transition-all"
                              style={{ width: `${(day.present / maxTrendValue) * 100}%` }}
                              title={`Present: ${day.present}`}
                            ></div>
                            <div
                              className="bg-red-500 rounded-r transition-all"
                              style={{ width: `${(day.absent / maxTrendValue) * 100}%` }}
                              title={`Absent: ${day.absent}`}
                            ></div>
                          </div>
                          <div className="flex gap-4 text-sm w-28 justify-end">
                            <span className="text-green-600">{day.present}</span>
                            <span className="text-red-600">{day.absent}</span>
                            <span className="font-medium text-gray-700">{day.rate}%</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-6 justify-center mt-6">
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 rounded bg-green-500"></div>
                      <span className="text-sm text-gray-600">Present</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 rounded bg-red-500"></div>
                      <span className="text-sm text-gray-600">Absent</span>
                    </div>
                  </div>
                </div>
              )}

              {activeView === "centers" && (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Center</th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase">Records</th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase">Present</th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase">Absent</th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase">Attendance %</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {centerStats.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-6 py-12 text-center text-gray-500">No centers found.</td>
                        </tr>
                      ) : (
                        centerStats.map((stat) => (
                          <tr key={stat.id} className="hover:bg-gray-50">
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center text-xl">🏢</div>
                                <p className="font-medium text-gray-900">{stat.name}</p>
                              </div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-center font-medium">{stat.total}</td>
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              <span className="px-2 py-1 bg-green-100 text-green-700 rounded-full text-sm">{stat.present}</span>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              <span className="px-2 py-1 bg-red-100 text-red-700 rounded-full text-sm">{stat.absent}</span>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              <div className="flex items-center justify-center gap-2">
                                <div className="w-24 bg-gray-200 rounded-full h-2">
                                  <div
                                    className={`h-2 rounded-full ${stat.rate >= 90 ? "bg-green-500" : stat.rate >= 75 ? "bg-yellow-500" : "bg-red-500"}`}
                                    style={{ width: `${stat.rate}%` }}
                                  ></div>
                                </div>
                                <span className="text-sm font-medium">{stat.rate}%</span>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {activeView === "recent" && (
                <div>
                  {records.length === 0 ? (
                    <div className="text-center py-12 text-gray-500">
                      <p className="text-4xl mb-2">🧾</p>
                      <p>No attendance records yet</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {records.map((record) => (
                        <div key={record.id} className="border rounded-lg p-4 hover:bg-gray-50 transition-colors">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-4">
                              <div className="w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center text-xl">
                                {(record.studentName || "?").charAt(0)}
                              </div>
                              <div>
                                <p className="font-medium text-gray-900">{record.studentName}</p>
                                <div className="flex items-center gap-2 mt-1 flex-wrap">
                                  <span className="text-sm text-gray-500">{record.centerName}</span>
                                  <span className="text-sm text-gray-600">📅 {record.date}</span>
                                  {record.checkInTime && (
                                    <span className="text-sm text-gray-600">
                                      ⏰ {new Date(record.checkInTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <span className={`px-3 py-1 text-sm rounded-full ${getStatusColor(record.status)}`}>
                              {record.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

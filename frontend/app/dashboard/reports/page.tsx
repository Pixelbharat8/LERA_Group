"use client";

import { useState, useEffect } from "react";
import Cookies from "js-cookie";
import { useLanguage } from "../../context/LanguageContext";
import { apiFetch } from "@/lib/api";

// A row of GET /api/reports is a ScheduledReport definition (academy_service entity).
interface ReportItem {
  id: string;
  name?: string;
  reportType?: string;
  frequency?: string;   // DAILY / WEEKLY / MONTHLY
  recipients?: string;
  nextRun?: string;
  lastRun?: string;
  enabled?: boolean;
}

export default function ReportsPage() {
  const { language, t } = useLanguage();
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [centreSummary, setCentreSummary] = useState<Record<string, unknown> | null>(null);
  const vi = language === "VI";
  const [genBusy, setGenBusy] = useState(false);

  useEffect(() => {
    fetchReports();
    try {
      const raw = Cookies.get("userData");
      if (!raw) return;
      const u = JSON.parse(decodeURIComponent(raw));
      const cid = u.centerId as string | undefined;
      if (cid) {
        apiFetch(`/api/reports/centre-summary?centerId=${encodeURIComponent(cid)}`)
          .then((d) => setCentreSummary(d as Record<string, unknown>))
          .catch(() => setCentreSummary(null));
      }
    } catch {
      setCentreSummary(null);
    }
  }, []);

  const fetchReports = async () => {
    setIsLoading(true);
    try {
      const data = await apiFetch("/api/reports");
      if (Array.isArray(data) && data.length > 0) {
        setReports(data);
      } else {
        setReports([]);
      }
    } catch {
      setReports([]);
    } finally {
      setIsLoading(false);
    }
  };

  const saveCsv = (csv: string, filename: string) => {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Generate a report now via the real backend endpoint and download the returned CSV.
  // The backend produces ONE report — a headcount summary (students, teachers, classes, active
  // enrolments) as CSV. The former Academic / Attendance / Financial / Performance choices, the
  // date range and the PDF/Excel options all produced that same file, so they are gone.
  const handleGenerate = async () => {
    setGenBusy(true);
    try {
      let centerId: string | undefined;
      try {
        const raw = Cookies.get("userData");
        if (raw) centerId = JSON.parse(decodeURIComponent(raw)).centerId;
      } catch {}
      const res = (await apiFetch("/api/reports/generate", {
        method: "POST",
        body: JSON.stringify({ reportType: "SUMMARY", centerId: centerId || null }),
      })) as { filename?: string; csv?: string };
      if (res?.csv) {
        saveCsv(res.csv, res.filename || "summary-report.csv");
      }
      setShowGenerateModal(false);
      fetchReports();
    } catch (e: any) {
      alert(e?.message || "Could not generate the report.");
    } finally {
      setGenBusy(false);
    }
  };

  const formatDate = (date?: Date | string | null) => {
    if (!date) return "—";
    // API JSON delivers generatedAt as a string, not a Date — coerce so .toLocaleDateString works.
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(language === "VI" ? "vi-VN" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  };

  // Download = generate this scheduled report's CSV now from live data.
  const handleDownload = async (report: ReportItem) => {
    try {
      const data = (await apiFetch(`/api/reports/${report.id}/download`)) as { filename?: string; csv?: string };
      if (!data?.csv) throw new Error(t("failedToDownload"));
      saveCsv(data.csv, data.filename || "summary-report.csv");
    } catch (e: any) {
      alert(e?.message || t("failedToDownload"));
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            📊 {t("reports")}
          </h1>
          <p className="text-gray-600 mt-1">
            {t("viewDownloadReports")}
          </p>
        </div>
        <button
          onClick={() => setShowGenerateModal(true)}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          + {t("generateReport")}
        </button>
      </div>

      {centreSummary && (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4">
          <h2 className="text-lg font-semibold text-emerald-900 mb-2">
            {language === "VI" ? "Tóm tắt trung tâm (live)" : "Centre snapshot (live)"}
          </h2>
          <dl className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-gray-600">{language === "VI" ? "Học viên" : "Active students"}</dt>
              <dd className="font-semibold">{String(centreSummary.activeStudents ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-gray-600">{language === "VI" ? "Lớp đang mở" : "Ongoing classes"}</dt>
              <dd className="font-semibold">{String(centreSummary.ongoingClasses ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-gray-600">{language === "VI" ? "GV có lớp" : "Teachers w/ classes"}</dt>
              <dd className="font-semibold">{String(centreSummary.teachersWithClasses ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-gray-600">{language === "VI" ? "Thu (30 ngày)" : "Paid revenue (30d)"}</dt>
              <dd className="font-semibold">{String(centreSummary.paidRevenueLast30Days ?? "—")}</dd>
            </div>
            <div>
              <dt className="text-gray-600">{language === "VI" ? "Điểm danh ~30d" : "Attendance ~30d"}</dt>
              <dd className="font-semibold">
                {centreSummary.approxAttendancePresentRate30d != null
                  ? `${Number(centreSummary.approxAttendancePresentRate30d).toFixed(1)}%`
                  : "—"}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Quick Stats */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
          <p className="text-2xl font-bold text-gray-900">{reports.length}</p>
          <p className="text-sm text-gray-600">{vi ? "Báo cáo định kỳ" : "Scheduled reports"}</p>
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
          <p className="text-2xl font-bold text-gray-900">{reports.filter(r => r.enabled !== false).length}</p>
          <p className="text-sm text-gray-600">{vi ? "Đang bật" : "Enabled"}</p>
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
          <p className="text-2xl font-bold text-gray-900">{reports.filter(r => r.enabled === false).length}</p>
          <p className="text-sm text-gray-600">{vi ? "Tạm dừng" : "Paused"}</p>
        </div>
      </div>

      {/* Scheduled reports list */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-gray-500">
            {t("loading")}
          </div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-gray-500">
            {t("noReportsFound")}
          </div>
        ) : (
          <div className="divide-y divide-gray-200">
            {reports.map(report => (
              <div key={report.id} className="p-4 hover:bg-gray-50 transition-colors">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="text-3xl">📝</div>
                    <div className="min-w-0">
                      <h3 className="font-medium text-gray-900 truncate">{report.name || (vi ? "Báo cáo tổng hợp" : "Summary report")}</h3>
                      <div className="flex flex-wrap items-center gap-2 mt-1 text-sm text-gray-500">
                        {report.frequency && (
                          <span className="px-2 py-0.5 text-xs rounded-full bg-blue-100 text-blue-700">{report.frequency}</span>
                        )}
                        <span className={`px-2 py-0.5 text-xs rounded-full ${report.enabled === false ? "bg-gray-100 text-gray-600" : "bg-green-100 text-green-700"}`}>
                          {report.enabled === false ? (vi ? "Tạm dừng" : "Paused") : (vi ? "Đang bật" : "Enabled")}
                        </span>
                        <span>{vi ? "Lần chạy tới" : "Next run"}: {formatDate(report.nextRun)}</span>
                        <span>•</span>
                        <span>{vi ? "Lần chạy gần nhất" : "Last run"}: {formatDate(report.lastRun)}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDownload(report)}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm whitespace-nowrap"
                  >
                    {t("download")} CSV
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Generate Report Modal */}
      {showGenerateModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-semibold">
                {t("generateNewReport")}
              </h2>
              <button
                onClick={() => setShowGenerateModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                ✕
              </button>
            </div>
            <div className="space-y-4">
              <p className="text-sm text-gray-700">
                {vi
                  ? "Báo cáo tổng hợp (CSV): số học viên, giáo viên, lớp học và ghi danh đang hoạt động — lấy từ dữ liệu hiện tại."
                  : "Summary report (CSV): number of students, teachers, classes and active enrolments, from live data."}
              </p>
              <div className="flex gap-2 justify-end pt-4">
                <button
                  onClick={() => setShowGenerateModal(false)}
                  className="px-4 py-2 text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50"
                >
                  {t("cancel")}
                </button>
                <button onClick={handleGenerate} disabled={genBusy} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                  {genBusy ? `${t("generating")}…` : t("generate")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

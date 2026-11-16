"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";
import { exportToExcel, datedFilename } from "@/lib/export-csv";

// GET /api/reports returns the scheduled-report definitions (ScheduledReport entity).
interface Report {
  id: string;
  name?: string | null;
  reportType?: string | null; // SUMMARY, STUDENTS, TEACHERS, ENROLLMENTS
  frequency?: string | null;  // DAILY, WEEKLY, MONTHLY
  recipients?: string | null;
  centerId?: string | null;
  nextRun?: string | null;
  lastRun?: string | null;
  enabled?: boolean | null;
}

const REPORT_TYPES = ["SUMMARY", "STUDENTS", "TEACHERS", "ENROLLMENTS"];

const typeOf = (r: Report) => (r.reportType || "").toUpperCase();
const formatDateTime = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString();
};
const titleCase = (s?: string | null) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : "—";

interface ReportMetric {
  label: string;
  value: string | number;
  change?: number;
  trend?: "up" | "down" | "stable";
}

export default function DirectorReportsPage() {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeType, setActiveType] = useState<string>("all");
  const [metrics, setMetrics] = useState<ReportMetric[]>([]);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  useEffect(() => {
    fetchReports();
    fetchMetrics();
  }, []);

  const fetchReports = async () => {
    try {
      setLoading(true);
      const data = await apiFetch("/api/reports").catch(() => []);
      
      // Show only real reports from the API — never fabricate a list.
      setReports(Array.isArray(data) ? data : (Array.isArray(data?.content) ? data.content : []));
    } catch (error) {
      console.error("Error fetching reports:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchMetrics = async () => {
    try {
      const [students, teachers, centers] = await Promise.all([
        apiFetch("/api/students").catch(() => []),
        apiFetch("/api/teachers").catch(() => []),
        apiFetch("/api/centers").catch(() => []),
      ]);

      // Real counts only; no fabricated fallbacks or invented trend percentages.
      // Metrics without a data source show "—" instead of made-up figures.
      setMetrics([
        { label: "Total Students", value: Array.isArray(students) ? students.length : 0 },
        { label: "Total Teachers", value: Array.isArray(teachers) ? teachers.length : 0 },
        { label: "Active Centers", value: Array.isArray(centers) ? centers.filter((c: any) => c.status === "ACTIVE").length : 0 },
        { label: "Avg. Class Size", value: "—" },
        { label: "Retention Rate", value: "—" },
        { label: "Satisfaction Score", value: "—" },
      ]);
    } catch (error) {
      console.error("Error fetching metrics:", error);
    }
  };

  const reportColumns = [
    { key: (r: Report) => r.name || "", label: "Name" },
    { key: (r: Report) => typeOf(r), label: "Report Type" },
    { key: (r: Report) => r.frequency || "", label: "Frequency" },
    { key: (r: Report) => r.nextRun || "", label: "Next Run" },
    { key: (r: Report) => r.lastRun || "", label: "Last Run" },
    { key: (r: Report) => (r.enabled === false ? "Disabled" : "Enabled"), label: "Status" },
  ];

  // Exports the list shown below (the scheduled-report definitions) as a spreadsheet.
  const handleExportAll = () => {
    exportToExcel(datedFilename("scheduled-reports"), filteredReports, reportColumns);
  };

  // Really generates the report from live data (POST /api/reports/generate) and downloads its CSV.
  const handleGenerateReport = async (report: Report) => {
    setGeneratingId(report.id);
    try {
      const result = await apiFetch("/api/reports/generate", {
        method: "POST",
        body: JSON.stringify({
          // The generator only produces the headcount summary, whatever type the row carries.
          type: "SUMMARY",
          ...(report.centerId ? { centerId: report.centerId } : {}),
        }),
      });
      if (!result?.csv) {
        alert("The report was generated but returned no data to download.");
        return;
      }
      const blob = new Blob(["\uFEFF" + result.csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename || `${datedFilename((typeOf(report) || "report").toLowerCase())}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err?.message || "Failed to generate report");
    } finally {
      setGeneratingId(null);
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "SUMMARY": return "bg-blue-100 text-blue-800";
      case "STUDENTS": return "bg-green-100 text-green-800";
      case "TEACHERS": return "bg-purple-100 text-purple-800";
      case "ENROLLMENTS": return "bg-orange-100 text-orange-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getTrendIcon = (trend?: string) => {
    switch (trend) {
      case "up": return "📈";
      case "down": return "📉";
      default: return "➡️";
    }
  };

  const filteredReports = activeType === "all" 
    ? reports 
    : reports.filter(r => typeOf(r) === activeType);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-gray-800">Reports & Analytics</h1>
          <p className="text-gray-600">Access organizational reports and insights</p>
        </div>
        <div className="flex gap-3">
          <Link href="/dashboard/director" className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200">
            ← Back to Dashboard
          </Link>
          <button onClick={handleExportAll} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
            📥 Export List
          </button>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {metrics.map((metric, i) => (
          <div key={i} className="bg-white rounded-xl shadow p-4">
            <p className="text-gray-500 text-xs mb-1">{metric.label}</p>
            <p className="text-xl font-bold">{metric.value}</p>
            {metric.change !== undefined && (
              <div className="flex items-center gap-1 mt-1">
                <span>{getTrendIcon(metric.trend)}</span>
                <span className={`text-xs ${metric.change >= 0 ? "text-green-600" : "text-red-600"}`}>
                  {metric.change >= 0 ? "+" : ""}{metric.change}%
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Report Type Filters */}
      <div className="bg-white rounded-xl shadow p-4">
        <div className="flex gap-2 flex-wrap">
          {["all", ...REPORT_TYPES].map((type) => (
            <button
              key={type}
              onClick={() => setActiveType(type)}
              className={`px-4 py-2 rounded-lg font-medium ${
                activeType === type ? "bg-blue-600 text-white" : "bg-gray-100 hover:bg-gray-200"
              }`}
            >
              {titleCase(type)}
            </button>
          ))}
        </div>
      </div>

      {/* Reports List */}
      <div className="bg-white rounded-xl shadow">
        <div className="p-6">
          <h3 className="text-lg font-bold mb-4">Scheduled Reports</h3>
          <div className="space-y-3">
            {filteredReports.length === 0 && (
              <p className="text-sm text-gray-500 py-6 text-center">No scheduled reports.</p>
            )}
            {filteredReports.map((report) => {
              const type = typeOf(report);
              return (
                <div key={report.id} className="flex items-center justify-between p-4 border rounded-lg hover:bg-gray-50">
                  <div className="flex items-center gap-4">
                    <div className="text-3xl">
                      {type === "STUDENTS" ? "👨‍🎓" :
                       type === "TEACHERS" ? "👥" :
                       type === "ENROLLMENTS" ? "📚" : "📊"}
                    </div>
                    <div>
                      <h4 className="font-medium">{report.name || "—"}</h4>
                      <div className="flex items-center gap-3 text-sm text-gray-500 flex-wrap">
                        <span>{titleCase(report.frequency)}</span>
                        <span>•</span>
                        <span>Next run: {formatDateTime(report.nextRun)}</span>
                        <span>•</span>
                        <span>Last run: {formatDateTime(report.lastRun)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {type && (
                      <span className={`px-3 py-1 rounded-full text-xs ${getTypeColor(type)}`}>
                        {type}
                      </span>
                    )}
                    <span className={`px-3 py-1 rounded-full text-xs ${
                      report.enabled === false ? "bg-gray-100 text-gray-600" : "bg-green-100 text-green-700"
                    }`}>
                      {report.enabled === false ? "Disabled" : "Enabled"}
                    </span>
                    <button
                      onClick={() => handleGenerateReport(report)}
                      disabled={generatingId === report.id}
                      className="px-4 py-2 bg-green-100 text-green-700 rounded-lg hover:bg-green-200 flex items-center gap-2 disabled:opacity-50"
                    >
                      <span>📥</span> {generatingId === report.id ? "Generating…" : "Generate now"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Report Generator — disabled until the report-generation backend ships. */}
      <div className="bg-white rounded-xl shadow p-6">
        <div className="flex items-center gap-2 mb-4">
          <h3 className="text-lg font-bold">Quick Report Generator</h3>
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">Coming soon</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { icon: "📊", label: "Daily Summary", desc: "Today's key metrics" },
            { icon: "📈", label: "Weekly Trends", desc: "7-day comparison" },
            { icon: "💰", label: "Revenue Report", desc: "Income breakdown" },
            { icon: "👨‍🎓", label: "Student Report", desc: "Enrollment status" },
          ].map((item, i) => (
            <button key={i} disabled title="Coming soon" className="p-4 border-2 border-dashed border-gray-200 rounded-lg text-left opacity-50 cursor-not-allowed">
              <span className="text-2xl">{item.icon}</span>
              <p className="font-medium mt-2">{item.label}</p>
              <p className="text-sm text-gray-500">{item.desc}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

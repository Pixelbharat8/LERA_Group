"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";

interface DashboardStats {
  totalStudents: number;
  totalTeachers: number;
  totalCenters: number;
  totalClasses: number;
  totalRevenue: number | null;
  pendingApprovals: number | null;
}

export default function CEODashboardPage() {
  const [stats, setStats] = useState<DashboardStats>({
    totalStudents: 0,
    totalTeachers: 0,
    totalCenters: 0,
    totalClasses: 0,
    totalRevenue: null,
    pendingApprovals: null,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      const [students, teachers, centers, classes, finance] = await Promise.all([
        apiFetch("/api/students").catch(() => []),
        apiFetch("/api/teachers").catch(() => []),
        apiFetch("/api/centers").catch(() => []),
        apiFetch("/api/classes").catch(() => []),
        apiFetch("/api/finance/dashboard").catch(() => null),
      ]);

      // Monthly revenue = the backend's own current-month figure (COMPLETED payments this month).
      // Bucketing by paidAt here missed payments recorded via the invoice screen, which have none.
      const monthlyRevenue =
        finance && finance.thisMonthRevenue != null && !isNaN(Number(finance.thisMonthRevenue))
          ? Number(finance.thisMonthRevenue)
          : null;

      setStats({
        totalStudents: Array.isArray(students) ? students.length : 0,
        totalTeachers: Array.isArray(teachers) ? teachers.length : 0,
        totalCenters: Array.isArray(centers) ? centers.length : 0,
        totalClasses: Array.isArray(classes) ? classes.length : 0,
        totalRevenue: monthlyRevenue,
        // Nothing counts approvals here; null renders "—" instead of a made-up 0.
        pendingApprovals: null,
      });
    } catch (err) {
      console.error("Failed to fetch dashboard data:", err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">👔 CEO Dashboard</h1>
        <p className="text-gray-500">Executive overview of LERA Academy operations</p>
      </div>

      {/* Executive Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
        <div className="bg-white p-4 rounded-lg shadow border-l-4 border-blue-500">
          <h3 className="text-gray-500 text-xs uppercase">Total Students</h3>
          <p className="text-2xl font-bold">{stats.totalStudents}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow border-l-4 border-green-500">
          <h3 className="text-gray-500 text-xs uppercase">Total Teachers</h3>
          <p className="text-2xl font-bold">{stats.totalTeachers}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow border-l-4 border-purple-500">
          <h3 className="text-gray-500 text-xs uppercase">Centers</h3>
          <p className="text-2xl font-bold">{stats.totalCenters}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow border-l-4 border-orange-500">
          <h3 className="text-gray-500 text-xs uppercase">Active Classes</h3>
          <p className="text-2xl font-bold">{stats.totalClasses}</p>
          <p className="text-xs text-blue-500 mt-1">Across all centers</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow border-l-4 border-teal-500">
          <h3 className="text-gray-500 text-xs uppercase">Monthly Revenue</h3>
          <p className="text-2xl font-bold">{stats.totalRevenue === null ? "—" : `${stats.totalRevenue.toLocaleString("vi-VN")} ₫`}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow border-l-4 border-red-500">
          <h3 className="text-gray-500 text-xs uppercase">Pending Approvals</h3>
          <p className="text-2xl font-bold">{stats.pendingApprovals ?? "—"}</p>
        </div>
      </div>

      {/* Quick Access Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Strategic Overview */}
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-xl font-bold mb-4">📊 Strategic Overview</h2>
          <div className="space-y-3">
            <Link href="/dashboard/superadmin" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Full Dashboard</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/superadmin/reports" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Reports & Analytics</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/ceo/growth" className="flex items-center justify-between p-3 bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 font-medium">
              <span>📈 Growth & Marketing KPIs</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/superadmin/centers" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Center Performance</span>
              <span>→</span>
            </Link>
          </div>
        </div>

        {/* Financial Management */}
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-xl font-bold mb-4">💰 Financial</h2>
          <div className="space-y-3">
            <Link href="/dashboard/finance" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Finance Dashboard</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/superadmin/payroll" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Payroll Overview</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/payments" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Payment Records</span>
              <span>→</span>
            </Link>
          </div>
        </div>

        {/* HR & Operations */}
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-xl font-bold mb-4">👥 HR & Operations</h2>
          <div className="space-y-3">
            <Link href="/dashboard/superadmin/users" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>User Management</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/superadmin/approvals" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Pending Approvals</span>
              <span>→</span>
            </Link>
            <Link href="/dashboard/attendance/leave-approvals" className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
              <span>Leave Requests</span>
              <span>→</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

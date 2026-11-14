"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";

// Website enrolment orders (public VNPay funnel) — payment_service EnrolmentOrder.
type OnlineOrder = {
  id: string;
  reference: string;
  courseCode?: string | null;
  amount?: number | null;
  studentName?: string | null;
  parentName?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: string | null;
  vnpTransactionNo?: string | null;
  createdAt?: string | null;
  paidAt?: string | null;
};

const money = (n?: number | null) =>
  n == null ? "—" : new Intl.NumberFormat("vi-VN").format(Number(n)) + "₫";

const when = (s?: string | null) => {
  if (!s) return "—";
  const d = new Date(s);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN");
};

const STATUS_STYLE: Record<string, string> = {
  PAID: "bg-green-100 text-green-800",
  PENDING: "bg-yellow-100 text-yellow-800",
  FAILED: "bg-red-100 text-red-800",
};

export default function OnlineOrdersPage() {
  const [orders, setOrders] = useState<OnlineOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState("all");

  const load = async () => {
    setLoading(true);
    setError(false);
    try {
      const data = await apiFetch("/api/payments/enrolment-orders");
      setOrders(Array.isArray(data) ? data : []);
    } catch {
      // Do not show "no orders" when we simply could not ask.
      setError(true);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const shown = filter === "all" ? orders : orders.filter((o) => (o.status || "") === filter);

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <Link href="/dashboard/finance" className="text-sm text-blue-700 hover:underline">← Finance</Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">Online enrolment orders</h1>
          <p className="text-sm text-gray-500">
            Orders started on the website enrolment page. The reference also appears in the matching CRM lead note.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by status"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="px-3 py-2 border rounded-lg bg-white text-sm"
          >
            <option value="all">All statuses</option>
            <option value="PAID">Paid</option>
            <option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option>
          </select>
          <button onClick={load} className="px-3 py-2 border rounded-lg text-sm hover:bg-gray-50">Refresh</button>
        </div>
      </div>

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : error ? (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-4">
          Could not load online orders. Please try again.
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-lg p-8 text-center text-gray-500">
          {orders.length === 0 ? "No online enrolment orders yet." : "No orders with this status."}
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-600">
              <tr>
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Payer</th>
                <th className="px-4 py-3 font-medium">Student</th>
                <th className="px-4 py-3 font-medium">Course</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium">Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-3 font-mono text-xs">
                    {o.reference}
                    {o.vnpTransactionNo ? <div className="text-gray-400">VNPay #{o.vnpTransactionNo}</div> : null}
                  </td>
                  <td className="px-4 py-3">
                    <div>{o.parentName || "—"}</div>
                    <div className="text-gray-500">{o.phone || "—"}</div>
                    {o.email ? <div className="text-gray-400 text-xs">{o.email}</div> : null}
                  </td>
                  <td className="px-4 py-3">{o.studentName || "—"}</td>
                  <td className="px-4 py-3">{o.courseCode || "—"}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{money(o.amount)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_STYLE[o.status || ""] || "bg-gray-100 text-gray-700"}`}>
                      {o.status || "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{when(o.createdAt)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{when(o.paidAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

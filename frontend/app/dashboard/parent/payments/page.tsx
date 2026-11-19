"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch } from "../../../../lib/api";
import { loadMyChildren } from "../../../../lib/parent-context";
import PayInvoiceModal from "@/components/payments/PayInvoiceModal";

interface Child {
  id: string;
  fullname: string;
  studentCode: string;
}

interface Payment {
  id: string;
  invoiceNumber: string;
  /** Invoice total. */
  amount: number;
  /** What has been received so far (settled payments). */
  paidAmount: number;
  /** What is still owed: total minus paid, never negative. */
  balance: number;
  dueDate: string;
  paidDate?: string;
  status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "CANCELLED";
  description: string;
}

export default function ParentPaymentsPage() {
  const searchParams = useSearchParams();
  const studentIdParam = searchParams?.get("studentId");

  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChildId, setSelectedChildId] = useState(studentIdParam || "");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [payTarget, setPayTarget] = useState<Payment | null>(null);

  useEffect(() => {
    fetchChildren();
  }, []);

  useEffect(() => {
    if (selectedChildId) fetchPayments(selectedChildId);
  }, [selectedChildId]);

  const fetchChildren = async () => {
    try {
      const rows = await loadMyChildren();
      const mappedChildren = rows.map((s) => ({
        id: s.id,
        fullname: s.fullname || "Unknown",
        studentCode: s.studentCode || "",
      }));
      setChildren(mappedChildren);
      if (!selectedChildId && mappedChildren.length > 0) {
        setSelectedChildId(mappedChildren[0].id);
      }
    } catch (err) {
      console.error(err);
      setChildren([]);
    } finally {
      setLoading(false);
    }
  };

  /**
   * What a parent owes is an INVOICE, not a payment. This used to list
   * `/api/payments?studentId=` and map each payment row as though it were an invoice, which got
   * everything wrong at once: a payment's status is COMPLETED/FAILED/REFUNDED, so it matched
   * none of PENDING/PAID/OVERDUE and both totals rendered as ₫0 next to a real ₫3,000,000
   * payment; the invoice number and due date were fabricated from the payment id and today's
   * date; a settled payment still offered a "Pay Now" button; and an unpaid invoice — the one
   * thing a parent most needs to see — never appeared at all, because no payment exists for it
   * yet. Load invoices and enrich them with their payment, exactly as the student page does.
   */
  const fetchPayments = async (studentId: string) => {
    try {
      setLoading(true);
      const invoicesData = await apiFetch(`/api/invoices?studentId=${studentId}`).catch(() => []);
      const invoices = Array.isArray(invoicesData) ? invoicesData : [];

      const paymentsByInvoice = new Map<string, any>();
      await Promise.all(
        invoices.map(async (inv: any) => {
          const rows = await apiFetch(`/api/payments/invoice/${inv.id}`).catch(() => []);
          if (Array.isArray(rows) && rows.length > 0) paymentsByInvoice.set(String(inv.id), rows[0]);
        })
      );

      setPayments(
        invoices.map((inv: any) => {
          const payment = paymentsByInvoice.get(String(inv.id));
          const rawStatus = String(inv.status || "PENDING").toUpperCase();
          const total = Number(inv.totalAmount) || 0;
          // The invoice API resolves paidAmount from settled payments and derives balance from
          // it. Showing the full total on a part-paid invoice asked the parent to pay again
          // what they had already paid.
          const paidAmount = Math.min(Number(inv.paidAmount) || 0, total);
          const balance =
            inv.balance != null ? Math.max(Number(inv.balance) || 0, 0) : Math.max(total - paidAmount, 0);
          const cancelled = ["CANCELLED", "CANCELED", "VOID", "REFUNDED"].includes(rawStatus);
          const status = cancelled
            ? "CANCELLED"
            : rawStatus === "PAID"
              ? "PAID"
              : rawStatus === "PARTIAL" || rawStatus === "PARTIALLY_PAID" || (paidAmount > 0 && balance > 0)
                ? "PARTIAL"
                : rawStatus;
          const isOverdue =
            status !== "PAID" && status !== "CANCELLED" && !!inv.dueDate && new Date(inv.dueDate) < new Date(new Date().toDateString());
          return {
            id: inv.id,
            invoiceNumber: inv.invoiceNumber || `INV-${String(inv.id).substring(0, 8)}`,
            amount: total,
            paidAmount: status === "PAID" ? total : paidAmount,
            balance: status === "PAID" || status === "CANCELLED" ? 0 : balance,
            dueDate: inv.dueDate || "",
            paidDate: payment?.paidAt || inv.paidAt,
            status: (isOverdue ? "OVERDUE" : status) as Payment["status"],
            description: inv.description || inv.notes || "Invoice Payment",
          };
        })
      );
    } catch (err) {
      console.error(err);
      setPayments([]);
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      PAID: "bg-green-100 text-green-800",
      PENDING: "bg-yellow-100 text-yellow-800",
      PARTIAL: "bg-blue-100 text-blue-800",
      CANCELLED: "bg-gray-100 text-gray-600",
      OVERDUE: "bg-red-100 text-red-800",
    };
    return colors[status] || "bg-gray-100 text-gray-800";
  };

  // Outstanding = what is still owed across every open invoice (part-paid ones count only their
  // remainder); Paid = everything actually received, including instalments on open invoices.
  const totalPending = payments.reduce((sum, p) => sum + p.balance, 0);
  const totalPaid = payments.filter((p) => p.status !== "CANCELLED").reduce((sum, p) => sum + p.paidAmount, 0);
  const statusLabel = (status: Payment["status"]) => (status === "PARTIAL" ? "PART PAID" : status);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
          <Link href="/dashboard/parent" className="hover:text-blue-600">Dashboard</Link>
          <span>/</span>
          <span className="text-gray-900">Payments</span>
        </div>
        <h1 className="text-3xl font-bold text-gray-900">💰 Payment History</h1>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <label className="block text-sm font-medium text-gray-700 mb-2">Select Child</label>
        <select value={selectedChildId} onChange={(e) => setSelectedChildId(e.target.value)} className="w-full md:w-1/2 px-4 py-2 border rounded-lg">
          <option value="">Choose a child...</option>
          {children.map((child) => (<option key={child.id} value={child.id}>{child.fullname} ({child.studentCode})</option>))}
        </select>
      </div>

      {selectedChildId && payments.length > 0 && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-lg shadow p-4">
              <div className="text-sm text-gray-500 mb-1">Still to pay</div>
              <div className="text-2xl font-bold text-yellow-600">₫{totalPending.toLocaleString()}</div>
            </div>
            <div className="bg-white rounded-lg shadow p-4">
              <div className="text-sm text-gray-500 mb-1">Total Paid</div>
              <div className="text-2xl font-bold text-green-600">₫{totalPaid.toLocaleString()}</div>
            </div>
            <div className="bg-white rounded-lg shadow p-4">
              <div className="text-sm text-gray-500 mb-1">Invoices</div>
              <div className="text-2xl font-bold text-gray-900">{payments.length}</div>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Invoice</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Description</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Due Date</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {payments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">{payment.invoiceNumber}</td>
                    <td className="px-6 py-4 text-sm">{payment.description}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <div className="font-medium">₫{payment.amount.toLocaleString()}</div>
                      {payment.status !== "PAID" && payment.status !== "CANCELLED" && payment.paidAmount > 0 && (
                        <div className="text-xs text-gray-500">
                          Paid ₫{payment.paidAmount.toLocaleString()} ·{" "}
                          <span className="font-medium text-gray-700">₫{payment.balance.toLocaleString()} left</span>
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">{payment.dueDate ? new Date(payment.dueDate).toLocaleDateString() : "—"}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-1 text-xs font-medium rounded ${getStatusColor(payment.status)}`}>{statusLabel(payment.status)}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      {payment.status !== "PAID" && payment.status !== "CANCELLED" && payment.balance > 0 && (
                        <button onClick={() => setPayTarget(payment)} className="text-blue-600 hover:text-blue-700 font-medium">Pay Now</button>
                      )}
                      {payment.status === "PAID" && payment.paidDate && (
                        <span className="text-gray-500 text-xs">Paid {new Date(payment.paidDate).toLocaleDateString()}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {selectedChildId && payments.length === 0 && !loading && (
        <div className="bg-white rounded-lg shadow p-12 text-center">
          <div className="text-6xl mb-4">💳</div>
          <h3 className="text-xl font-semibold mb-2">No Payment Records</h3>
          <p className="text-gray-500">No payment data found for this child.</p>
        </div>
      )}

      {payTarget && (
        <PayInvoiceModal
          invoiceNumber={payTarget.invoiceNumber}
          amount={payTarget.balance}
          currency="VND"
          onClose={() => setPayTarget(null)}
        />
      )}
    </div>
  );
}

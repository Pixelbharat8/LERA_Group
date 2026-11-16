"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import { useLanguage } from "../../context/LanguageContext";
import { publicFetch } from "../../../lib/api";

type Verdict = "checking" | "paid" | "pending" | "failed" | "invalid" | "unknown";

function ResultInner() {
  const { language } = useLanguage();
  const EN = language === "EN";
  const params = useSearchParams();
  const status = params.get("status") || "failed";
  const ref = params.get("ref") || "";

  // ?status= is only a hint — anyone can type it. The order record decides what we show.
  const [verdict, setVerdict] = useState<Verdict>(ref ? "checking" : status === "invalid" ? "invalid" : "failed");

  // After about a minute of checking we stop; say so instead of claiming the page still updates.
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!ref) return;
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      attempts += 1;
      try {
        const o: any = await publicFetch(`/api/public/payment/order/${encodeURIComponent(ref)}`);
        if (cancelled) return;
        if (o?.status === "PAID") return setVerdict("paid");
        if (o?.status === "FAILED") return setVerdict(status === "invalid" ? "invalid" : "failed");
        setVerdict("pending");
      } catch (e: any) {
        if (cancelled) return;
        // No such order: nothing to wait for.
        if (e?.status === 404) return setVerdict(status === "invalid" ? "invalid" : "failed");
        setVerdict("unknown");
      }
      // The bank's confirmation can land a little after the redirect — re-check for about a minute.
      if (attempts < 12) timer = setTimeout(check, 5000);
      else setGaveUp(true);
    };
    check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ref, status]);

  const ok = verdict === "paid";
  const waiting = !gaveUp && (verdict === "checking" || verdict === "pending" || verdict === "unknown");
  const icon = ok ? "🎉" : waiting ? "⏳" : verdict === "invalid" ? "⚠️" : "❌";
  const title = ok
    ? (EN ? "Payment successful" : "Thanh toán thành công")
    : verdict === "checking"
      ? (EN ? "Checking your payment…" : "Đang kiểm tra thanh toán…")
      : verdict === "pending"
        ? (EN ? "We are confirming your payment" : "Chúng tôi đang xác nhận thanh toán của bạn")
        : verdict === "unknown"
          ? (EN ? "We could not check your payment just now" : "Hiện chưa kiểm tra được thanh toán")
          : verdict === "invalid"
            ? (EN ? "Could not verify payment" : "Không xác minh được thanh toán")
            : (EN ? "Payment not completed" : "Thanh toán chưa hoàn tất");
  const body = ok
    ? (EN
        ? "Thank you! Your payment has been received. Our team will be in touch to finalise your enrolment and schedule."
        : "Cảm ơn bạn! Chúng tôi đã nhận được thanh toán. Đội ngũ của chúng tôi sẽ liên hệ để hoàn tất đăng ký và xếp lịch.")
    : verdict === "checking"
      ? (EN ? "One moment please." : "Vui lòng chờ trong giây lát.")
      : verdict === "pending"
        ? (EN
            ? (gaveUp
                ? "The bank has still not confirmed this payment. If money was deducted, please contact us with your reference and we will sort it out — do not pay again. If nothing was deducted, you can try again."
                : "Your payment has not been confirmed by the bank yet. This page updates automatically. If money was deducted and this does not change, please contact us with your reference.")
            : (gaveUp
                ? "Ngân hàng vẫn chưa xác nhận thanh toán này. Nếu đã bị trừ tiền, vui lòng liên hệ kèm mã tham chiếu để được hỗ trợ — đừng thanh toán lại. Nếu chưa bị trừ tiền, bạn có thể thử lại."
                : "Ngân hàng chưa xác nhận thanh toán của bạn. Trang này sẽ tự cập nhật. Nếu đã bị trừ tiền mà trạng thái không đổi, vui lòng liên hệ kèm mã tham chiếu."))
        : verdict === "unknown"
          ? (EN
              ? "We could not reach our payment records. Please refresh this page in a moment, or contact us with your reference."
              : "Chưa kết nối được dữ liệu thanh toán. Vui lòng tải lại trang sau ít phút hoặc liên hệ kèm mã tham chiếu.")
          : verdict === "invalid"
            ? (EN
                ? "We couldn't verify this payment securely. If money was deducted, please contact us with your reference and we'll resolve it."
                : "Chúng tôi không thể xác minh thanh toán này một cách an toàn. Nếu đã bị trừ tiền, vui lòng liên hệ kèm mã tham chiếu để được hỗ trợ.")
            : (EN
                ? "Your payment was not completed. You can try again or reserve a place and pay later."
                : "Thanh toán của bạn chưa hoàn tất. Bạn có thể thử lại hoặc giữ chỗ và thanh toán sau.");

  return (
    <div className="min-h-screen bg-gray-50">
      <Header />
      <section className="pt-32 pb-24">
        <div className="max-w-xl mx-auto px-4">
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 text-center">
            <div className="text-6xl mb-4">{icon}</div>
            <h1 className="text-2xl font-bold text-gray-900 mb-3">{title}</h1>
            <p className="text-gray-600 mb-6">{body}</p>
            {ref && (
              <p className="text-xs text-gray-400 mb-6">{EN ? "Reference" : "Mã tham chiếu"}: {ref}</p>
            )}
            <div className="flex flex-wrap gap-3 justify-center">
              {ok ? (
                <Link href="/" className="px-6 py-3 bg-brand-navy text-white font-semibold rounded-lg hover:bg-blue-900">
                  {EN ? "Back to home" : "Về trang chủ"}
                </Link>
              ) : (
                <>
                  {/* No "try again" while a payment may still be confirming — that invites paying twice. */}
                  {!waiting && (
                    <Link href="/enroll" className="px-6 py-3 bg-brand-navy text-white font-semibold rounded-lg hover:bg-blue-900">
                      {EN ? "Try again" : "Thử lại"}
                    </Link>
                  )}
                  <Link href="/contact" className="px-6 py-3 border border-gray-300 text-gray-700 font-semibold rounded-lg hover:bg-gray-50">
                    {EN ? "Contact us" : "Liên hệ"}
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}

export default function EnrollResultPage() {
  return (
    <Suspense fallback={null}>
      <ResultInner />
    </Suspense>
  );
}

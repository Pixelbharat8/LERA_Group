"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Header from "../components/Header";
import Footer from "../components/Footer";
import ConsentCheckbox from "../components/ConsentCheckbox";
import { useLanguage } from "../context/LanguageContext";
import { publicFetch } from "../../lib/api";
import { usePageContent } from "@/hooks/usePageContent";
import { ENROLMENT_LEAD_CONTEXT } from "../../lib/english-centre-vertical-scope";

interface Course {
  id?: string;
  code: string;
  name: string;
  nameVi?: string;
  ageFrom?: number;
  ageTo?: number;
  level?: string;
  price?: number;
  isActive?: boolean;
}

const fmt = (n?: number) => (n == null ? "" : new Intl.NumberFormat("vi-VN").format(n) + "₫");

function EnrollInner() {
  const { language } = useLanguage();
  const EN = language === "EN";
  const { c } = usePageContent("enroll"); // editable in Chairman → Website Content → Enrol page
  const params = useSearchParams();
  const presetCode = params.get("course") || "";

  const [courses, setCourses] = useState<Course[]>([]);
  const [form, setForm] = useState({
    courseCode: presetCode,
    studentName: "",
    studentAge: "",
    parentName: "",
    phone: "",
    email: "",
    startPref: "",
    notes: "",
    website: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [consent, setConsent] = useState(false);
  const [payEnabled, setPayEnabled] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const data = await publicFetch("/api/courses/active");
        const list = (Array.isArray(data) ? data : []).filter((c: Course) => c.isActive !== false);
        setCourses(list);
        if (!presetCode && list.length > 0) setForm((f) => ({ ...f, courseCode: f.courseCode || "" }));
      } catch {
        setCourses([]);
      }
      try {
        // Online card payment shows only when a VNPay merchant account is configured.
        const st = await publicFetch("/api/public/payment/status");
        setPayEnabled(!!st?.enabled);
      } catch {
        setPayEnabled(false);
      }
    })();
  }, [presetCode]);

  // Capture the enrolment lead (shared by both "reserve" and "pay now").
  // paymentRef: the online order reference, so CRM staff can match this lead to its payment.
  const captureLead = async (paymentRef?: string) => {
    const courseLabel = selected ? `${selected.name}${selected.price ? ` (${fmt(selected.price)}/mo)` : ""}` : form.courseCode || "—";
    const note =
      `[Online enrolment] Course: ${courseLabel}` +
      ` | Student: ${form.studentName.trim() || "—"}${form.studentAge ? `, age ${form.studentAge}` : ""}` +
      ` | Preferred start: ${form.startPref || "—"}` +
      (form.notes.trim() ? ` | Notes: ${form.notes.trim()}` : "") +
      (paymentRef ? ` | Online payment ref: ${paymentRef}` : "") +
      ` | Consent: parental data-processing consent given ${new Date().toISOString()}`;
    await publicFetch("/api/public/leads", {
      method: "POST",
      body: JSON.stringify({
        parentName: form.parentName.trim() || form.studentName.trim(),
        parentPhone: form.phone.trim(),
        parentEmail: form.email.trim() || undefined,
        studentName: form.studentName.trim() || undefined,
        studentAge: form.studentAge ? parseInt(form.studentAge, 10) : undefined,
        interestedProgramId: selected?.id || undefined,
        preferredSchedule: form.startPref || undefined,
        notes: note,
        utmSource: ENROLMENT_LEAD_CONTEXT.utmSource,
        utmMedium: ENROLMENT_LEAD_CONTEXT.utmMedium,
        utmCampaign: form.courseCode || ENROLMENT_LEAD_CONTEXT.utmCampaign,
        website: form.website,
      }),
    });
  };

  const payNow = async () => {
    if (!form.courseCode || !form.studentName.trim() || !form.parentName.trim() || !form.phone.trim()) {
      alert(EN ? "Please fill in the required fields first." : "Vui lòng điền các trường bắt buộc trước.");
      return;
    }
    if (!selected?.price) return;
    setSubmitting(true);
    try {
      // Order first, so the lead note can carry its reference. If the order cannot be created the
      // enquiry is still captured and the visitor gets the "reserve, pay later" confirmation.
      let res: any = null;
      try {
        res = await publicFetch("/api/public/payment/enrolment", {
          method: "POST",
          body: JSON.stringify({
            courseCode: form.courseCode,
            amount: selected.price,
            studentName: form.studentName.trim(),
            parentName: form.parentName.trim(),
            phone: form.phone.trim(),
            email: form.email.trim() || undefined,
            locale: EN ? "en" : "vn",
          }),
        });
      } catch {
        res = null;
      }
      await captureLead(res?.enabled && res?.txnRef ? res.txnRef : undefined);
      if (res?.enabled && res?.paymentUrl) {
        window.location.href = res.paymentUrl; // redirect to VNPay
        return;
      }
      // Payment not actually available — fall back to the reserve confirmation.
      setDone(true);
    } catch {
      alert(EN ? "Something went wrong. Please try again." : "Đã có lỗi. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const selected = courses.find((c) => c.code === form.courseCode);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await captureLead();
      setDone(true);
    } catch {
      alert(EN ? "Something went wrong. Please try again." : "Đã có lỗi. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <Header />

      <section className="pt-32 pb-12 bg-gradient-to-br from-brand-navy via-blue-800 to-blue-700 text-white">
        <div className="max-w-3xl mx-auto px-4 text-center">
          <h1 className="text-5xl md:text-6xl font-extrabold mb-4">
            {c("hero_title", EN ? "Enrol online" : "Đăng ký nhập học")}
          </h1>
          <p className="text-lg text-white/90">
            {c("hero_subtitle", EN
              ? "Reserve your child's place in a few steps. Our team confirms availability and sends payment details — no payment needed now."
              : "Giữ chỗ cho con chỉ trong vài bước. Đội ngũ của chúng tôi sẽ xác nhận chỗ trống và gửi thông tin thanh toán — chưa cần thanh toán ngay.")}
          </p>
        </div>
      </section>

      <section className="py-12">
        <div className="max-w-2xl mx-auto px-4">
          {done ? (
            <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8">
              <div className="text-5xl mb-4 text-center">🎉</div>
              <h2 className="text-2xl font-bold text-gray-900 text-center mb-3">
                {c("confirm_heading", EN ? "Enrolment request received" : "Đã nhận yêu cầu nhập học")}
              </h2>
              <p className="text-gray-600 text-center mb-6">
                {c("confirm_message", EN
                  ? "Thank you! Our team will confirm your place and send payment instructions shortly."
                  : "Cảm ơn bạn! Đội ngũ của chúng tôi sẽ xác nhận chỗ và gửi hướng dẫn thanh toán trong thời gian sớm nhất.")}
              </p>
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-sm text-blue-900">
                <p className="font-semibold mb-1">{EN ? "Next steps" : "Các bước tiếp theo"}</p>
                <ul className="list-disc list-inside space-y-1">
                  <li>{EN ? "We confirm class availability and your start date." : "Chúng tôi xác nhận lớp còn chỗ và ngày bắt đầu."}</li>
                  <li>{EN ? "You receive tuition & payment details (bank transfer or at the centre)." : "Bạn nhận thông tin học phí & thanh toán (chuyển khoản hoặc tại trung tâm)."}</li>
                  <li>{EN ? "Your place is secured once payment is confirmed." : "Chỗ học được giữ sau khi xác nhận thanh toán."}</li>
                </ul>
              </div>
              <div className="text-center mt-6">
                <Link href="/" className="text-blue-700 font-semibold underline">{EN ? "Back to home" : "Về trang chủ"}</Link>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 space-y-4">
              <input type="text" name="website" value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Programme *" : "Chương trình *"}</label>
                <select required value={form.courseCode}
                  aria-label={EN ? "Programme" : "Chương trình"}
                  onChange={(e) => setForm({ ...form, courseCode: e.target.value })}
                  className="w-full px-4 py-2 border rounded-lg bg-white">
                  <option value="">{EN ? "Select a programme…" : "Chọn chương trình…"}</option>
                  {courses.map((c) => (
                    <option key={c.code} value={c.code}>
                      {(EN ? c.name : (c.nameVi || c.name)) + (c.price ? ` — ${fmt(c.price)}/mo` : "")}
                    </option>
                  ))}
                </select>
                {selected && (
                  <p className="text-sm text-gray-500 mt-1">
                    {selected.ageFrom != null ? `${EN ? "Ages" : "Tuổi"} ${selected.ageFrom}–${selected.ageTo}` : ""}
                    {selected.price ? ` · ${fmt(selected.price)}/${EN ? "month" : "tháng"}` : ""}
                  </p>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Student name *" : "Tên học viên *"}</label>
                  <input required aria-label={EN ? "Student name" : "Tên học viên"} className="w-full px-4 py-2 border rounded-lg"
                    value={form.studentName} onChange={(e) => setForm({ ...form, studentName: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Student age" : "Tuổi học viên"}</label>
                  <input type="number" min={2} max={99} aria-label={EN ? "Student age" : "Tuổi học viên"} className="w-full px-4 py-2 border rounded-lg"
                    value={form.studentAge} onChange={(e) => setForm({ ...form, studentAge: e.target.value })} />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Parent / contact name *" : "Tên phụ huynh / liên hệ *"}</label>
                  <input required aria-label={EN ? "Parent / contact name" : "Tên phụ huynh / liên hệ"} className="w-full px-4 py-2 border rounded-lg"
                    value={form.parentName} onChange={(e) => setForm({ ...form, parentName: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Phone *" : "Điện thoại *"}</label>
                  <input required aria-label={EN ? "Phone" : "Điện thoại"} className="w-full px-4 py-2 border rounded-lg"
                    value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                  <input type="email" aria-label="Email" className="w-full px-4 py-2 border rounded-lg"
                    value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Preferred start" : "Thời gian bắt đầu mong muốn"}</label>
                  <input aria-label={EN ? "Preferred start" : "Thời gian bắt đầu mong muốn"} className="w-full px-4 py-2 border rounded-lg"
                    placeholder={EN ? "e.g. Next month" : "VD: Tháng sau"}
                    value={form.startPref} onChange={(e) => setForm({ ...form, startPref: e.target.value })} />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{EN ? "Anything else?" : "Thông tin thêm?"}</label>
                <textarea rows={2} aria-label={EN ? "Anything else?" : "Thông tin thêm?"} className="w-full px-4 py-2 border rounded-lg"
                  value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>

              <ConsentCheckbox variant="parental" checked={consent} onChange={setConsent} />

              <button type="submit" disabled={submitting || !consent}
                className="w-full py-3 rounded-lg bg-brand-navy text-white font-semibold hover:bg-blue-900 disabled:opacity-50">
                {submitting ? (EN ? "Submitting…" : "Đang gửi…") : (EN ? "Reserve my place" : "Giữ chỗ cho con")}
              </button>

              {payEnabled && selected?.price ? (
                <button type="button" onClick={payNow} disabled={submitting || !consent}
                  className="w-full py-3 rounded-lg bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-50">
                  {EN ? `Pay ${fmt(selected.price)} now & secure your place →` : `Thanh toán ${fmt(selected.price)} & giữ chỗ ngay →`}
                </button>
              ) : null}

              <p className="text-xs text-gray-400 text-center">
                {payEnabled && selected?.price
                  ? (EN
                      ? "Pay securely online via VNPay, or reserve now and pay later."
                      : "Thanh toán an toàn qua VNPay, hoặc giữ chỗ trước và thanh toán sau.")
                  : (EN
                      ? "No payment is taken now — we'll confirm availability and send payment details."
                      : "Chưa thu tiền ngay — chúng tôi sẽ xác nhận chỗ và gửi thông tin thanh toán.")}
              </p>
            </form>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default function EnrollPage() {
  return (
    <Suspense fallback={null}>
      <EnrollInner />
    </Suspense>
  );
}

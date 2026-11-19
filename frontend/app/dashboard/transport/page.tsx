"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useLanguage } from "../../context/LanguageContext";
import { apiFetch } from "../../../lib/api";

interface Route {
  id: string;
  routeCode?: string | null;
  name?: string | null;
  startPoint?: string | null;
  endPoint?: string | null;
  // Times come from the route's schedule and the driver/vehicle from what that schedule
  // assigns, so a route with no active schedule legitimately has none of them.
  departureTime?: string | null;
  arrivalTime?: string | null;
  driver?: string | null;
  vehicle?: string | null;
  // capacity is the assigned vehicle's; null when no vehicle is scheduled.
  capacity?: number | null;
  enrolled: number;
  status: "active" | "inactive";
}

// The signed-in person's own registration, as /api/transport/my-registration resolves it. A
// registration is one stop on one route plus a direction (PICKUP / DROP / BOTH) — there are no
// separate pickup and drop-off points on the row.
interface TransportRegistration {
  id: string;
  routeName?: string | null;
  stopName?: string | null;
  transportType?: string | null;
  // Stored ACTIVE / PENDING / SUSPENDED / INACTIVE, sent lowercased.
  status?: string | null;
  monthlyFee?: number | null;
}

interface RouteStopOption {
  id: string;
  name?: string | null;
  nameVi?: string | null;
  address?: string | null;
}

interface StudentOption {
  id: string;
  fullname?: string | null;
  studentCode?: string | null;
}

const TRANSPORT_TYPES = ["BOTH", "PICKUP", "DROP"] as const;

export default function TransportPage() {
  const { language } = useLanguage();
  const isVietnamese = language === "VI";
  const [routes, setRoutes] = useState<Route[]>([]);
  const [myRegistration, setMyRegistration] = useState<TransportRegistration | null>(null);
  const [loading, setLoading] = useState(true);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // The registration form, opened for one route at a time.
  const [formRoute, setFormRoute] = useState<Route | null>(null);
  const [stops, setStops] = useState<RouteStopOption[]>([]);
  const [stopsLoading, setStopsLoading] = useState(false);
  const [stopId, setStopId] = useState("");
  const [transportType, setTransportType] = useState<string>("BOTH");
  const [studentQuery, setStudentQuery] = useState("");
  const [studentResults, setStudentResults] = useState<StudentOption[]>([]);
  const [studentSearching, setStudentSearching] = useState(false);
  const [studentSearched, setStudentSearched] = useState(false);
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [saving, setSaving] = useState(false);
  const [registered, setRegistered] = useState<string | null>(null);

  const t = {
    title: isVietnamese ? "Dịch vụ Đưa đón" : "Transport Service",
    myTransport: isVietnamese ? "Đăng ký của tôi" : "My Registration",
    availableRoutes: isVietnamese ? "Tuyến đường có sẵn" : "Available Routes",
    route: isVietnamese ? "Tuyến" : "Route",
    stop: isVietnamese ? "Điểm dừng" : "Stop",
    direction: isVietnamese ? "Chiều" : "Direction",
    student: isVietnamese ? "Học viên" : "Student",
    searchStudent: isVietnamese ? "Tìm theo tên hoặc mã học viên" : "Search by name or student code",
    search: isVietnamese ? "Tìm" : "Search",
    chooseStudent: isVietnamese ? "Chọn học viên" : "Choose a student",
    chooseStop: isVietnamese ? "Chọn điểm dừng" : "Choose a stop",
    noStudents: isVietnamese ? "Không tìm thấy học viên nào." : "No students found.",
    noStops: isVietnamese
      ? "Tuyến này chưa có điểm dừng nào được ghi nhận, nên chưa thể đăng ký. Mỗi đăng ký phải gắn với một điểm dừng của tuyến."
      : "This route has no stops recorded yet, so nobody can be registered on it. A registration has to name one of the route's stops.",
    registerStudent: isVietnamese ? "Đăng ký học viên" : "Register a student",
    registerOn: isVietnamese ? "Đăng ký học viên vào tuyến" : "Register a student on",
    save: isVietnamese ? "Lưu đăng ký" : "Save registration",
    saving: isVietnamese ? "Đang lưu..." : "Saving...",
    close: isVietnamese ? "Đóng" : "Close",
    noRoutes: isVietnamese ? "Chưa có tuyến nào." : "No routes to show.",
    loadFailed: isVietnamese ? "Không tải được dữ liệu đưa đón." : "Transport data could not be loaded.",
    notRecorded: isVietnamese ? "Chưa ghi nhận" : "Not recorded",
    departure: isVietnamese ? "Khởi hành" : "Departure",
    arrival: isVietnamese ? "Đến nơi" : "Arrival",
    driver: isVietnamese ? "Tài xế" : "Driver",
    vehicle: isVietnamese ? "Phương tiện" : "Vehicle",
    capacity: isVietnamese ? "Sức chứa" : "Capacity",
    enrolled: isVietnamese ? "Đã đăng ký" : "Enrolled",
    monthlyFee: isVietnamese ? "Phí hàng tháng" : "Monthly Fee",
    cancel: isVietnamese ? "Hủy" : "Cancel",
    active: isVietnamese ? "Đang hoạt động" : "Active",
    pending: isVietnamese ? "Đang chờ" : "Pending",
    contactInfo: isVietnamese ? "Thông tin liên hệ" : "Contact Information",
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      // my-registration is the caller's own, resolved server-side from their sign-in. Staff and
      // administrators have no student record, so it is empty for them and the panel is hidden.
      const [routesData, regData] = await Promise.all([
        apiFetch("/api/transport/routes"),
        apiFetch("/api/transport/my-registration").catch(() => null),
      ]);
      setRoutes(Array.isArray(routesData) ? routesData : []);
      setMyRegistration(regData && typeof regData === "object" && regData.id ? regData : null);
      setLoadFailed(false);
    } catch (error) {
      // Don't fabricate routes/registration on failure — show the real (empty) state.
      console.error("Failed to load transport data:", error);
      setRoutes([]);
      setMyRegistration(null);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (amount?: number | null) => {
    if (amount == null || Number.isNaN(amount)) return "—";
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
  };

  // With no vehicle assigned there is no capacity to compare against: an unknown capacity is
  // not a full route, and it must not turn the seats bar into a NaN width.
  const isFull = (route: Route) =>
    route.capacity != null && route.capacity > 0 && route.enrolled >= route.capacity;

  const fillPercent = (route: Route) =>
    route.capacity != null && route.capacity > 0
      ? Math.min(100, (route.enrolled / route.capacity) * 100)
      : 0;

  const typeLabel = (type?: string | null) => {
    switch ((type ?? "").toUpperCase()) {
      case "PICKUP": return isVietnamese ? "Chỉ đón" : "Pickup only";
      case "DROP": return isVietnamese ? "Chỉ trả" : "Drop-off only";
      case "BOTH": return isVietnamese ? "Đón và trả" : "Pickup and drop-off";
      default: return type || "—";
    }
  };

  const stopLabel = (stop: RouteStopOption) =>
    (isVietnamese && stop.nameVi ? stop.nameVi : stop.name) || stop.address || "—";

  // A registration row needs a student, one of the route's stops and a direction. The old button
  // posted a route name and two free-text points instead, which the server always refused.
  const openRegister = async (route: Route) => {
    setFormRoute(route);
    setRegisterError(null);
    setRegistered(null);
    setStops([]);
    setStopId("");
    setTransportType("BOTH");
    setStudent(null);
    setStudentQuery("");
    setStudentResults([]);
    setStudentSearched(false);
    setStopsLoading(true);
    try {
      const data = await apiFetch(`/api/transport/routes/${route.id}/stops`);
      setStops(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Failed to load route stops:", error);
      setStops([]);
      setRegisterError(
        isVietnamese ? "Không tải được các điểm dừng của tuyến này." : "Could not load this route's stops."
      );
    } finally {
      setStopsLoading(false);
    }
  };

  const searchStudents = async () => {
    const q = studentQuery.trim();
    if (q.length < 2) return;
    setStudentSearching(true);
    setRegisterError(null);
    try {
      const data = await apiFetch(`/api/students/search?q=${encodeURIComponent(q)}`);
      const list: StudentOption[] = Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : [];
      setStudentResults(list);
      setStudent(null);
      setStudentSearched(true);
    } catch (error) {
      console.error("Failed to search students:", error);
      setStudentResults([]);
      setRegisterError(isVietnamese ? "Không tìm được học viên." : "Could not search students.");
    } finally {
      setStudentSearching(false);
    }
  };

  const handleRegister = async () => {
    if (!formRoute || !student || !stopId || saving) return;
    setSaving(true);
    setRegisterError(null);
    try {
      const saved = await apiFetch("/api/transport/register", {
        method: "POST",
        body: JSON.stringify({
          studentId: student.id,
          routeId: formRoute.id,
          stopId,
          transportType,
        }),
      });
      const status = String(saved?.status ?? "PENDING").toUpperCase();
      setRegistered(
        isVietnamese
          ? `Đã lưu đăng ký của ${student.fullname ?? ""} trên tuyến ${formRoute.name ?? ""} (trạng thái: ${status}).`
          : `Registration saved for ${student.fullname ?? "the student"} on ${formRoute.name ?? "this route"} (status: ${status}).`
      );
      setFormRoute(null);
      await fetchData();
    } catch (error) {
      console.error("Failed to register for transport:", error);
      const detail = error instanceof Error && error.message ? ` (${error.message})` : "";
      setRegisterError(
        (isVietnamese ? "Không thể lưu đăng ký." : "The registration could not be saved.") + detail
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      {/* Header */}
      <div className="mb-6">
        <nav className="text-sm text-gray-500 mb-2">
          <Link href="/dashboard" className="hover:text-blue-600">Dashboard</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-900">{t.title}</span>
        </nav>
        <h1 className="text-3xl font-bold text-gray-900">{t.title}</h1>
      </div>

      {/* Only for someone who has a transport registration of their own. Staff and administrators
          have none, and an always-empty "My Registration" box told them nothing. */}
      {myRegistration && (
        <div className="bg-white rounded-xl shadow-sm p-6 mb-6">
          <h2 className="text-xl font-bold text-gray-900 mb-4">{t.myTransport}</h2>
          <div className="bg-gradient-to-r from-blue-50 to-purple-50 rounded-xl p-6">
            <div className="flex items-start justify-between">
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="text-3xl">🚐</span>
                  <div>
                    <h3 className="font-bold text-lg text-gray-900">{myRegistration.routeName || t.notRecorded}</h3>
                    <span className={`inline-block px-3 py-1 rounded-full text-sm ${myRegistration.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                      {myRegistration.status === 'active'
                        ? t.active
                        : myRegistration.status === 'pending' || !myRegistration.status
                          ? t.pending
                          : myRegistration.status.toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-gray-500">{t.stop}</p>
                    <p className="font-medium text-gray-900">{myRegistration.stopName || t.notRecorded}</p>
                  </div>
                  <div>
                    <p className="text-gray-500">{t.direction}</p>
                    <p className="font-medium text-gray-900">{typeLabel(myRegistration.transportType)}</p>
                  </div>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm text-gray-500">{t.monthlyFee}</p>
                <p className="text-2xl font-bold text-blue-600">{formatCurrency(myRegistration.monthlyFee)}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Available Routes */}
      <div className="bg-white rounded-xl shadow-sm p-6">
        <h2 className="text-xl font-bold text-gray-900 mb-4">{t.availableRoutes}</h2>
        {loading ? (
          <div className="text-center py-12">
            <div className="animate-spin w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full mx-auto"></div>
          </div>
        ) : loadFailed ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{t.loadFailed}</div>
        ) : routes.length === 0 ? (
          <div className="text-center py-8 text-gray-500">{t.noRoutes}</div>
        ) : (
          <div className="space-y-4">
            {registered && (
              <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
                {registered}
              </div>
            )}
            {registerError && !formRoute && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {registerError}
              </div>
            )}
            {routes.map(route => (
              <div key={route.id} className="border border-gray-200 rounded-xl p-5 hover:shadow-md transition-shadow">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex-1">
                    <h3 className="font-bold text-lg text-gray-900 mb-2">{route.name}</h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                      <div>
                        <p className="text-gray-500">{t.departure}</p>
                        <p className="font-medium">{route.departureTime || "—"}</p>
                      </div>
                      <div>
                        <p className="text-gray-500">{t.arrival}</p>
                        <p className="font-medium">{route.arrivalTime || "—"}</p>
                      </div>
                      <div>
                        <p className="text-gray-500">{t.driver}</p>
                        <p className="font-medium">{route.driver || "—"}</p>
                      </div>
                      <div>
                        <p className="text-gray-500">{t.vehicle}</p>
                        <p className="font-medium">{route.vehicle || "—"}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-center">
                      <p className="text-sm text-gray-500">{t.capacity}</p>
                      <p className="font-bold text-lg">{route.enrolled}/{route.capacity ?? "—"}</p>
                      <div className="w-24 h-2 bg-gray-200 rounded-full mt-1">
                        <div
                          className={`h-full rounded-full ${isFull(route) ? 'bg-red-500' : 'bg-green-500'}`}
                          style={{ width: `${fillPercent(route)}%` }}
                        ></div>
                      </div>
                    </div>
                    <button
                      onClick={() => openRegister(route)}
                      disabled={isFull(route)}
                      className={`px-6 py-3 rounded-lg font-medium ${isFull(route) ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
                    >
                      {t.registerStudent}
                    </button>
                  </div>
                </div>

                {formRoute?.id === route.id && (
                  <div className="mt-4 border-t border-gray-200 pt-4">
                    <h4 className="font-semibold text-gray-900 mb-3">{t.registerOn} {route.name}</h4>
                    {registerError && (
                      <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        {registerError}
                      </div>
                    )}
                    {stopsLoading ? (
                      <p className="text-sm text-gray-500">…</p>
                    ) : stops.length === 0 ? (
                      <p className="rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">{t.noStops}</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-sm text-gray-600 mb-1">{t.student}</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={studentQuery}
                              onChange={(e) => { setStudentQuery(e.target.value); setStudentSearched(false); }}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchStudents(); } }}
                              placeholder={t.searchStudent}
                              className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={searchStudents}
                              disabled={studentSearching || studentQuery.trim().length < 2}
                              className="px-3 py-2 bg-gray-100 rounded-lg hover:bg-gray-200 disabled:opacity-50"
                            >
                              {t.search}
                            </button>
                          </div>
                          {studentResults.length > 0 ? (
                            <select
                              value={student?.id ?? ""}
                              onChange={(e) => setStudent(studentResults.find(s => s.id === e.target.value) ?? null)}
                              className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg"
                            >
                              <option value="">{t.chooseStudent}</option>
                              {studentResults.map(s => (
                                <option key={s.id} value={s.id}>
                                  {[s.fullname, s.studentCode].filter(Boolean).join(" — ")}
                                </option>
                              ))}
                            </select>
                          ) : (
                            studentSearched && !studentSearching && (
                              <p className="mt-2 text-xs text-gray-500">{t.noStudents}</p>
                            )
                          )}
                        </div>
                        <div>
                          <label className="block text-sm text-gray-600 mb-1">{t.stop}</label>
                          <select
                            value={stopId}
                            onChange={(e) => setStopId(e.target.value)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                          >
                            <option value="">{t.chooseStop}</option>
                            {stops.map(stop => (
                              <option key={stop.id} value={stop.id}>{stopLabel(stop)}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm text-gray-600 mb-1">{t.direction}</label>
                          <select
                            value={transportType}
                            onChange={(e) => setTransportType(e.target.value)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                          >
                            {TRANSPORT_TYPES.map(type => (
                              <option key={type} value={type}>{typeLabel(type)}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                    <div className="mt-4 flex gap-2">
                      {stops.length > 0 && (
                        <button
                          type="button"
                          onClick={handleRegister}
                          disabled={saving || !student || !stopId}
                          className="px-5 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {saving ? t.saving : t.save}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setFormRoute(null); setRegisterError(null); }}
                        className="px-5 py-2 text-gray-600 hover:text-gray-900"
                      >
                        {t.close}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Contact Info */}
      <div className="mt-6 bg-gradient-to-r from-blue-600 to-purple-600 rounded-xl p-6 text-white">
        <h3 className="font-bold text-lg mb-2">{t.contactInfo}</h3>
        <p className="text-blue-100 mb-4">{isVietnamese ? "Liên hệ để biết thêm thông tin về dịch vụ đưa đón" : "Contact us for more information about transport service"}</p>
        <div className="flex gap-4">
          <a href="tel:0387633141" className="px-4 py-2 bg-white/20 rounded-lg hover:bg-white/30 flex items-center gap-2">
            📞 0387.633.141
          </a>
          <a href="mailto:transport@leraacademy.edu.vn" className="px-4 py-2 bg-white/20 rounded-lg hover:bg-white/30 flex items-center gap-2">
            📧 transport@leraacademy.edu.vn
          </a>
        </div>
      </div>
    </div>
  );
}

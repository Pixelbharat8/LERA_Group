"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";
import { resolveMyTeacherId } from "../../../../lib/teacher-context";

// GET /api/schedules/ta/{id} returns the WEEKLY RECURRENCE of each class the TA assists:
// { id, classId, className, dayOfWeek: "MONDAY", startTime: "18:00", endTime, roomName/roomNumber/room,
//   location, isOnline }. There is no per-session date, teacher name, student count or session
// status in it — the page used to read those and rendered "NaN" day numbers and an empty grid.
interface ScheduleItem {
  id: string;
  className: string;
  dayOfWeek: string; // MONDAY … SUNDAY
  startTime: string; // HH:mm
  endTime: string;
  room?: string;
  isOnline?: boolean;
}

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const dayLabel = (d: string) => (d ? d.charAt(0) + d.slice(1).toLowerCase() : "");
const hhmm = (t?: string | null) => (t ? String(t).slice(0, 5) : "");
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : NaN;
};

export default function TASchedulePage() {
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("calendar");

  useEffect(() => {
    fetchSchedules();
  }, []);

  const fetchSchedules = async () => {
    try {
      setLoading(true);
      const taEntityId = await resolveMyTeacherId();
      if (!taEntityId) {
        setSchedules([]);
        return;
      }

      const data = await apiFetch(`/api/schedules/ta/${taEntityId}`).catch(() => []);

      setSchedules(
        (Array.isArray(data) ? data : [])
          .filter((s: any) => s && s.isActive !== false && s.dayOfWeek)
          .map((s: any) => ({
            id: String(s.id),
            className: s.className || "Class",
            dayOfWeek: String(s.dayOfWeek).toUpperCase(),
            startTime: hhmm(s.startTime),
            endTime: hhmm(s.endTime),
            room: s.roomName || s.roomNumber || s.room || s.location || undefined,
            isOnline: s.isOnline === true,
          }))
      );
    } catch (error) {
      console.error("Error fetching schedules:", error);
    } finally {
      setLoading(false);
    }
  };

  const byDay = (day: string) =>
    schedules
      .filter((s) => s.dayOfWeek === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const todayName = DAYS[new Date().getDay()];
  const todaySchedules = byDay(todayName);
  const weeklyMinutes = schedules.reduce((total, s) => {
    const d = minutes(s.endTime) - minutes(s.startTime);
    return total + (Number.isFinite(d) && d > 0 ? d : 0);
  }, 0);
  const weeklyHours = Math.round((weeklyMinutes / 60) * 10) / 10;

  const place = (s: ScheduleItem) => (s.isOnline ? "Online" : s.room || "");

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
          <h1 className="text-3xl font-bold text-gray-800">My Schedule</h1>
          <p className="text-gray-600">Weekly timetable of the classes you assist</p>
        </div>
        <div className="flex gap-3">
          <Link href="/dashboard/ta" className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200">
            ← Back to Dashboard
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: `Today (${dayLabel(todayName)})`, value: todaySchedules.length, icon: "📅", color: "bg-blue-500" },
          { label: "Sessions per week", value: schedules.length, icon: "📊", color: "bg-green-500" },
          { label: "Weekly hours", value: `${weeklyHours}h`, icon: "⏰", color: "bg-purple-500" },
        ].map((stat, i) => (
          <div key={i} className="bg-white rounded-xl shadow p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-gray-500 text-sm">{stat.label}</p>
                <p className="text-2xl font-bold">{stat.value}</p>
              </div>
              <div className={`${stat.color} p-3 rounded-full text-xl`}>{stat.icon}</div>
            </div>
          </div>
        ))}
      </div>

      {/* View Toggle */}
      <div className="bg-white rounded-xl shadow p-4 flex justify-end gap-2">
        <button
          onClick={() => setViewMode("calendar")}
          className={`px-4 py-2 rounded-lg ${viewMode === "calendar" ? "bg-blue-600 text-white" : "bg-gray-100"}`}
        >
          Week View
        </button>
        <button
          onClick={() => setViewMode("list")}
          className={`px-4 py-2 rounded-lg ${viewMode === "list" ? "bg-blue-600 text-white" : "bg-gray-100"}`}
        >
          List
        </button>
      </div>

      {/* Schedule Display */}
      {schedules.length === 0 ? (
        <div className="bg-white rounded-xl shadow text-center py-12 text-gray-500">
          <p className="text-4xl mb-4">📅</p>
          <p>No weekly sessions are scheduled for your classes</p>
        </div>
      ) : viewMode === "list" ? (
        <div className="bg-white rounded-xl shadow">
          <div className="p-6 space-y-4">
            {DAYS.flatMap((day) => byDay(day)).map((schedule) => (
              <div key={schedule.id} className="border rounded-lg p-4 hover:shadow-md transition-shadow">
                <div className="flex items-start gap-4">
                  <div className={`text-center rounded-lg p-3 min-w-[80px] ${schedule.dayOfWeek === todayName ? "bg-blue-100" : "bg-blue-50"}`}>
                    <p className="text-lg font-bold text-blue-700">{dayLabel(schedule.dayOfWeek).slice(0, 3)}</p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-800">{schedule.className}</h3>
                    <div className="flex flex-wrap gap-3 mt-2 text-sm text-gray-500">
                      <span>⏰ {schedule.startTime} - {schedule.endTime}</span>
                      {place(schedule) && <span>📍 {place(schedule)}</span>}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow overflow-x-auto">
          <div className="min-w-[800px]">
            {/* Week Header */}
            <div className="grid grid-cols-7 border-b">
              {DAYS.map((day) => (
                <div key={day} className={`p-4 text-center border-r last:border-r-0 ${day === todayName ? "bg-blue-50" : ""}`}>
                  <p className={`font-semibold ${day === todayName ? "text-blue-600" : "text-gray-700"}`}>{dayLabel(day).slice(0, 3)}</p>
                </div>
              ))}
            </div>

            {/* Schedule Grid */}
            <div className="grid grid-cols-7 min-h-[400px]">
              {DAYS.map((day) => {
                const daySchedules = byDay(day);
                return (
                  <div key={day} className={`p-2 border-r last:border-r-0 ${day === todayName ? "bg-blue-50" : ""}`}>
                    <div className="space-y-2">
                      {daySchedules.map((s) => (
                        <div key={s.id} className="bg-blue-100 border-l-4 border-blue-600 p-2 rounded text-xs">
                          <p className="font-semibold truncate">{s.className}</p>
                          <p className="text-gray-600">{s.startTime} - {s.endTime}</p>
                          {place(s) && <p className="text-gray-500 truncate">{place(s)}</p>}
                        </div>
                      ))}
                      {daySchedules.length === 0 && (
                        <p className="text-gray-400 text-xs text-center py-4">No classes</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

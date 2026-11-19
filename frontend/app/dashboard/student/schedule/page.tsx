"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  loadMyWeeklySchedule,
  resolveMyStudentId,
  SCHEDULE_TIME_UNSET,
} from "../../../../lib/student-context";

interface ScheduleItem {
  id: string;
  day: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  className: string;
  courseName: string;
  teacherName: string;
  room: string;
}

const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// The grid always shows 08:00–20:00 and widens to cover any class outside that window.
const DEFAULT_FIRST_HOUR = 8;
const DEFAULT_LAST_HOUR = 20;

/** Hour (0–23) a slot starts in, or null when the class has no time recorded. */
function startHour(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!m) return null;
  const h = Number(m[1]);
  return h >= 0 && h <= 23 ? h : null;
}

function timeLabel(item: { startTime: string; endTime: string }): string {
  if (item.startTime === SCHEDULE_TIME_UNSET) return "Time not set";
  if (item.endTime === SCHEDULE_TIME_UNSET) return item.startTime;
  return `${item.startTime} - ${item.endTime}`;
}

export default function StudentSchedulePage() {
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"week" | "list">("week");
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    fetchSchedule();
  }, []);

  const fetchSchedule = async () => {
    try {
      setLoading(true);
      setLoadError(false);
      const studentId = await resolveMyStudentId();
      if (!studentId) {
        setSchedule([]);
        return;
      }
      const slots = await loadMyWeeklySchedule(studentId);
      setSchedule(
        slots.map((s) => ({
          id: s.id,
          day: s.day,
          dayNumber: s.dayNumber,
          startTime: s.startTime,
          endTime: s.endTime,
          className: s.className,
          courseName: s.courseName,
          teacherName: s.teacherName,
          room: s.room,
        }))
      );
    } catch (err) {
      console.error(err);
      setSchedule([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const now = new Date();
  const todayName = now.toLocaleDateString("en-US", { weekday: "long" });
  const todayIndex = DAYS_OF_WEEK.indexOf(todayName);
  const nowHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  const todaysClasses = schedule.filter((s) => s.day === todayName);

  // Still to come in this Monday–Sunday week: later days, plus today's classes that have not
  // started yet (a class with no recorded time counts until its day is over).
  const remainingThisWeek = schedule.filter((s) => {
    const idx = DAYS_OF_WEEK.indexOf(s.day);
    if (idx < 0) return false;
    if (idx > todayIndex) return true;
    if (idx < todayIndex) return false;
    return s.startTime === SCHEDULE_TIME_UNSET || s.startTime > nowHHMM;
  });

  const timedHours = schedule
    .map((s) => startHour(s.startTime))
    .filter((h): h is number => h !== null);
  const firstHour = Math.min(DEFAULT_FIRST_HOUR, ...timedHours);
  const lastHour = Math.max(DEFAULT_LAST_HOUR, ...timedHours);
  const hourRows = Array.from({ length: lastHour - firstHour + 1 }, (_, i) => firstHour + i);
  const untimed = schedule.filter((s) => startHour(s.startTime) === null);
  const slotClass = "bg-blue-100 text-blue-800 border-blue-300";

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
          <Link href="/dashboard/student" className="hover:text-blue-600">Dashboard</Link>
          <span>/</span>
          <span className="text-gray-900">My Schedule</span>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">📅 My Schedule</h1>
            <p className="text-gray-500 mt-1">Your weekly class timetable</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setViewMode("week")}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                viewMode === "week" ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              📆 Week View
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                viewMode === "list" ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              📋 List View
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Total Classes/Week</div>
          <div className="text-2xl font-bold text-gray-900">{schedule.length}</div>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Today's Classes</div>
          <div className="text-2xl font-bold text-blue-600">{todaysClasses.length}</div>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Still To Come This Week</div>
          <div className="text-2xl font-bold text-green-600">{remainingThisWeek.length}</div>
        </div>
      </div>

      {/* Today's Classes Quick View */}
      {todaysClasses.length > 0 && (
        <div className="bg-gradient-to-r from-blue-500 to-blue-600 rounded-xl shadow-lg p-6 text-white">
          <h2 className="text-xl font-bold mb-4">📌 Today's Classes</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {todaysClasses.map((item) => (
              <div key={item.id} className="bg-white/10 backdrop-blur rounded-lg p-4">
                <div className="font-semibold">{item.className}</div>
                <div className="text-sm opacity-90">{timeLabel(item)}</div>
                <div className="text-sm opacity-75">📍 {item.room}</div>
                <div className="text-sm opacity-75">👩‍🏫 {item.teacherName}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loadError ? (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-6 text-center">
          <p className="mb-3">Your schedule could not be loaded.</p>
          <button onClick={fetchSchedule} className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700">
            Try again
          </button>
        </div>
      ) : schedule.length === 0 ? (
        <div className="bg-white rounded-lg shadow p-12 text-center">
          <div className="text-6xl mb-4">📅</div>
          <h3 className="text-xl font-semibold mb-2">No classes scheduled</h3>
          <p className="text-gray-500">You have no current classes with a weekly schedule.</p>
        </div>
      ) : viewMode === "week" ? (
        /* Week View - Timetable */
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead>
                <tr className="bg-gray-50 border-b">
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase w-20">Time</th>
                  {DAYS_OF_WEEK.map((day) => (
                    <th key={day} className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hourRows.map((hour) => (
                  <tr key={hour} className="border-b">
                    <td className="px-4 py-2 text-sm font-medium text-gray-500">
                      {String(hour).padStart(2, "0")}:00
                    </td>
                    {DAYS_OF_WEEK.map((day) => {
                      // Every class that STARTS within this hour — 17:30 belongs in the 17:00 row.
                      const classesAtTime = schedule.filter(
                        (s) => s.day === day && startHour(s.startTime) === hour
                      );
                      return (
                        <td key={day} className="px-2 py-2 align-top">
                          {classesAtTime.map((c) => (
                            <div key={c.id} className={`p-2 mb-1 last:mb-0 rounded-lg text-xs ${slotClass}`}>
                              <div className="font-semibold truncate">{c.className}</div>
                              <div className="opacity-75">{timeLabel(c)}</div>
                              <div className="opacity-75">📍 {c.room}</div>
                            </div>
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {untimed.length > 0 && (
                  <tr className="border-b bg-gray-50">
                    <td className="px-4 py-2 text-sm font-medium text-gray-500">Time not set</td>
                    {DAYS_OF_WEEK.map((day) => (
                      <td key={day} className="px-2 py-2 align-top">
                        {untimed
                          .filter((s) => s.day === day)
                          .map((c) => (
                            <div key={c.id} className="p-2 mb-1 last:mb-0 rounded-lg text-xs bg-gray-100 text-gray-800 border-gray-300">
                              <div className="font-semibold truncate">{c.className}</div>
                              <div className="opacity-75">📍 {c.room}</div>
                            </div>
                          ))}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* List View */
        <div className="space-y-4">
          {DAYS_OF_WEEK.map((day) => {
            const dayClasses = schedule.filter(s => s.day === day);
            if (dayClasses.length === 0) return null;
            
            return (
              <div key={day} className="bg-white rounded-lg shadow overflow-hidden">
                <div className="bg-gray-50 px-6 py-3 border-b">
                  <h3 className="font-bold text-gray-900">{day}</h3>
                </div>
                <div className="divide-y">
                  {dayClasses.map((item) => (
                    <div key={item.id} className="p-4 hover:bg-gray-50 flex items-center gap-4">
                      <div className="text-center min-w-[80px]">
                        {item.startTime === SCHEDULE_TIME_UNSET ? (
                          <div className="text-sm font-medium text-gray-500">Time not set</div>
                        ) : (
                          <>
                            <div className="text-lg font-bold text-blue-600">{item.startTime}</div>
                            {item.endTime !== SCHEDULE_TIME_UNSET && (
                              <div className="text-xs text-gray-500">to {item.endTime}</div>
                            )}
                          </>
                        )}
                      </div>
                      <div className="flex-1">
                        <div className="font-semibold text-gray-900">{item.className}</div>
                        <div className="text-sm text-gray-600">{item.courseName}</div>
                        <div className="flex gap-4 text-sm text-gray-500 mt-1">
                          <span>👩‍🏫 {item.teacherName}</span>
                          <span>📍 {item.room}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { loadMyChildren } from "../../../../lib/parent-context";
import { loadGradeRows, type GradeRow } from "../../../../lib/student-context";

interface Child {
  id: string;
  fullname: string;
  studentCode: string;
}

type Grade = GradeRow;

/** "UNIT_TEST" → "UNIT TEST" for display. */
const typeLabel = (t: string) => t.replace(/_/g, " ");

export default function ParentGradesPage() {
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChildId, setSelectedChildId] = useState("");
  const [grades, setGrades] = useState<Grade[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Tabs are the exam types that actually occur in this child's results.
  const [filter, setFilter] = useState<string>("ALL");

  useEffect(() => {
    fetchChildren();
  }, []);

  useEffect(() => {
    if (selectedChildId) {
      fetchGrades(selectedChildId);
    }
  }, [selectedChildId]);

  const fetchChildren = async () => {
    try {
      const rows = await loadMyChildren();
      const mappedChildren = rows.map((s) => ({
        id: s.id,
        fullname: s.fullname || "Student",
        studentCode: s.studentCode || "",
      }));
      setChildren(mappedChildren);
      if (mappedChildren.length > 0) {
        setSelectedChildId(mappedChildren[0].id);
      } else {
        setLoading(false);
      }
    } catch (err) {
      console.error(err);
      setChildren([]);
    }
  };

  const fetchGrades = async (studentId: string) => {
    try {
      setLoading(true);
      setLoadError(false);
      setFilter("ALL");
      setGrades(await loadGradeRows(studentId));
    } catch (err) {
      console.error(err);
      setGrades([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  // Must match GradeController.letterGrade in academy_service, which is what actually gets STORED
  // on exam_results and printed on report cards. This page previously used a finer 9-band scale
  // (A-, B+, B-, C+, C-), so a single 82% exam showed the stored "B" in its row and a computed
  // "B+" in the Average Grade tile — two letters for one score, on one screen.
  //
  // If LERA wants +/- grades, the change belongs in the backend so it is stored once, not in four
  // separate frontend copies that already disagree with each other and with the database.
  const calculateGrade = (score: number, maxScore: number): string => {
    const percentage = maxScore > 0 ? (score / maxScore) * 100 : 0;
    if (percentage >= 90) return "A";
    if (percentage >= 80) return "B";
    if (percentage >= 70) return "C";
    if (percentage >= 60) return "D";
    return "F";
  };

  const getGradeColor = (grade: string) => {
    if (grade.startsWith("A")) return "bg-green-100 text-green-800";
    if (grade.startsWith("B")) return "bg-blue-100 text-blue-800";
    if (grade.startsWith("C")) return "bg-yellow-100 text-yellow-800";
    if (grade.startsWith("D")) return "bg-orange-100 text-orange-800";
    return "bg-red-100 text-red-800";
  };

  const getExamTypeColor = (type: string) => {
    const colors: Record<string, string> = {
      QUIZ: "bg-purple-100 text-purple-800",
      UNIT_TEST: "bg-blue-100 text-blue-800",
      MIDTERM: "bg-orange-100 text-orange-800",
      FINAL: "bg-red-100 text-red-800",
    };
    return colors[type] || "bg-gray-100 text-gray-800";
  };

  const examTypes = Array.from(new Set(grades.map((g) => g.examType).filter(Boolean))).sort();
  const filteredGrades = filter === "ALL" ? grades : grades.filter((g) => g.examType === filter);
  const letterOf = (g: Grade) =>
    g.grade || (g.percentage !== null ? calculateGrade(g.percentage, 100) : "");
  // Average only over results whose percentage is known.
  const scored = grades.filter((g) => g.percentage !== null);
  const avgPercentage = scored.length > 0
    ? Math.round(scored.reduce((sum, g) => sum + (g.percentage ?? 0), 0) / scored.length)
    : null;

  if (loading && !grades.length) {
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
          <Link href="/dashboard/parent" className="hover:text-blue-600">Dashboard</Link>
          <span>/</span>
          <span className="text-gray-900">Children's Grades</span>
        </div>
        <h1 className="text-3xl font-bold text-gray-900">📊 Children's Grades & Results</h1>
        <p className="text-gray-500 mt-1">View your children's exam results and performance</p>
      </div>

      {/* Child Selector */}
      <div className="bg-white rounded-lg shadow p-6">
        <label className="block text-sm font-medium text-gray-700 mb-2">Select Child</label>
        <select
          value={selectedChildId}
          onChange={(e) => setSelectedChildId(e.target.value)}
          className="w-full md:w-1/2 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
        >
          {children.map((child) => (
            <option key={child.id} value={child.id}>
              {child.fullname} ({child.studentCode})
            </option>
          ))}
        </select>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Total Exams</div>
          <div className="text-2xl font-bold text-gray-900">{grades.length}</div>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Average Score</div>
          <div className="text-2xl font-bold text-blue-600">{avgPercentage !== null ? `${avgPercentage}%` : "—"}</div>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Average Grade</div>
          <div className="text-2xl font-bold text-green-600">{avgPercentage !== null ? calculateGrade(avgPercentage, 100) : "—"}</div>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <div className="text-sm text-gray-500 mb-1">Excellent (A)</div>
          <div className="text-2xl font-bold text-purple-600">
            {grades.filter(g => letterOf(g).startsWith("A")).length}
          </div>
        </div>
      </div>

      {/* Performance Overview */}
      {avgPercentage !== null && avgPercentage >= 80 && (
        <div className="bg-green-50 border-l-4 border-green-400 p-4 rounded-r-lg">
          <div className="flex items-center">
            <span className="text-2xl mr-3">🌟</span>
            <div>
              <p className="font-semibold text-green-800">Excellent Performance!</p>
              <p className="text-sm text-green-700">
                Your child is performing very well with an average of {avgPercentage}%.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="bg-white rounded-lg shadow p-2">
        <div className="flex flex-wrap gap-2">
          {["ALL", ...examTypes].map((type) => (
            <button
              key={type}
              onClick={() => setFilter(type)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                filter === type ? "bg-blue-600 text-white" : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              {typeLabel(type)}
            </button>
          ))}
        </div>
      </div>

      {/* Grades List */}
      <div className="space-y-4">
        {loadError ? (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-6 text-center">
            Grades could not be loaded. Please try again.
          </div>
        ) : filteredGrades.length === 0 ? (
          <div className="bg-white rounded-lg shadow p-12 text-center">
            <div className="text-6xl mb-4">📋</div>
            <h3 className="text-xl font-semibold mb-2">No Grades Found</h3>
            <p className="text-gray-500">
              {filter === "ALL" ? "No grades recorded yet." : `No ${typeLabel(filter).toLowerCase()} results.`}
            </p>
          </div>
        ) : (
          filteredGrades.map((grade) => (
            <div key={grade.id} className="bg-white rounded-lg shadow hover:shadow-lg transition-shadow p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <h3 className="text-lg font-semibold">{grade.examName || "—"}</h3>
                    {grade.examType && (
                      <span className={`px-2 py-0.5 text-xs font-medium rounded ${getExamTypeColor(grade.examType)}`}>
                        {typeLabel(grade.examType)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm text-gray-600 mb-3">
                    {grade.className && <span>🏫 {grade.className}</span>}
                    {grade.teacherName && <span>👩‍🏫 {grade.teacherName}</span>}
                    {grade.examDate && <span>📅 {new Date(grade.examDate).toLocaleDateString()}</span>}
                  </div>
                  {grade.feedback && (
                    <div className="bg-gray-50 rounded-lg p-3 text-sm text-gray-700">
                      <span className="font-medium">Teacher's Feedback:</span> {grade.feedback}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-3xl font-bold text-gray-900">
                    {grade.score}{grade.maxScore !== null ? `/${grade.maxScore}` : ""}
                  </div>
                  {grade.percentage !== null && <div className="text-lg text-gray-500">{grade.percentage}%</div>}
                  {letterOf(grade) && (
                    <span className={`inline-block mt-2 px-3 py-1 text-sm font-bold rounded ${getGradeColor(letterOf(grade))}`}>
                      {letterOf(grade)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

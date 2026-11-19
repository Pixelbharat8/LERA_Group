"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";
import { resolveMyStudent, type StudentRow } from "../../../../lib/student-context";

type AccountInfo = { email?: string; centerId?: string; centerName?: string };

// Only fields that exist on the academy Student record. There is no address, city, country
// or separate first/last name on it, so the page does not offer them.
interface ProfileData {
  id: string;
  fullname: string;
  fullnameVi: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  gender: string;
  schoolName: string;
  grade: string;
  studentCode: string;
  enrollmentDate: string;
  status: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  avatarUrl: string;
  centerName: string;
}

// What a student may change themselves (PUT /api/students/self). Name, date of birth, school
// details and centre are kept by the centre's staff.
interface EditableFields {
  phone: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

function editableFrom(p: ProfileData): EditableFields {
  return {
    phone: p.phone,
    emergencyContactName: p.emergencyContactName,
    emergencyContactPhone: p.emergencyContactPhone,
  };
}

export default function StudentProfilePage() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [formData, setFormData] = useState<EditableFields>({
    phone: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    fetchProfile();
  }, []);

  const toProfile = (row: StudentRow, account: AccountInfo | null, previous?: ProfileData | null): ProfileData => {
    // The student row carries only a centre id. The account record (own settings) has the
    // centre's name; use it only when it is the same centre, otherwise show nothing.
    const sameCenter =
      !!account?.centerName &&
      !!row.centerId &&
      String(account.centerId ?? "") === String(row.centerId);
    return {
      id: row.id,
      fullname: row.fullname || "",
      fullnameVi: row.fullnameVi || "",
      email: row.email || account?.email || "",
      phone: row.phone || "",
      dateOfBirth: row.dateOfBirth || "",
      gender: row.gender || "",
      schoolName: row.schoolName || "",
      grade: row.grade || "",
      studentCode: row.studentCode || "",
      enrollmentDate: row.enrollmentDate || "",
      status: row.status || "",
      emergencyContactName: row.emergencyContactName || "",
      emergencyContactPhone: row.emergencyContactPhone || "",
      avatarUrl: row.avatarUrl || "",
      centerName: sameCenter ? String(account?.centerName) : previous?.centerName || "",
    };
  };

  const fetchProfile = async () => {
    try {
      setLoading(true);
      const studentData = await resolveMyStudent();
      if (!studentData) {
        setProfile(null);
        return;
      }
      // Own account record — { success, data: user }. Self-service, so a student may read it.
      const settings = await apiFetch("/api/users/me/settings", {}, { silent: true }).catch(() => null);
      const account: AccountInfo | null = settings?.data ?? null;
      const next = toProfile(studentData, account);
      setProfile(next);
      setFormData(editableFrom(next));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!profile?.id) return;

    setSaving(true);
    setMessage(null);

    try {
      // Self-service endpoint: the server finds the record from the signed-in user, and only
      // accepts these fields. The saved row it returns is what we display.
      const saved = (await apiFetch(`/api/students/self`, {
        method: "PUT",
        body: JSON.stringify({
          phone: formData.phone.trim(),
          emergencyContactName: formData.emergencyContactName.trim(),
          emergencyContactPhone: formData.emergencyContactPhone.trim(),
        }),
      })) as StudentRow | null;
      if (!saved || !saved.id) {
        throw new Error("The server did not confirm the change.");
      }

      const next = toProfile(saved, null, profile);
      next.email = next.email || profile.email;
      setProfile(next);
      setFormData(editableFrom(next));
      setEditing(false);
      setMessage({ type: "success", text: "Profile updated successfully!" });
    } catch (err) {
      console.error(err);
      const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
      setMessage({ type: "error", text: `Your changes were not saved${detail}. Please try again.` });
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (profile) setFormData(editableFrom(profile));
    setEditing(false);
    setMessage(null);
  };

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
          <span className="text-gray-900">My Profile</span>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">👤 My Profile</h1>
            <p className="text-gray-500 mt-1">Your details, and the contact information you can update</p>
          </div>
          {!editing && profile && (
            <button
              onClick={() => setEditing(true)}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              ✏️ Edit Profile
            </button>
          )}
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-lg ${message.type === "success" ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
          {message.type === "success" ? "✅" : "❌"} {message.text}
        </div>
      )}

      {!profile ? (
        <div className="bg-white rounded-lg shadow p-12 text-center text-gray-500">
          No student record is linked to this account yet. Please contact your centre.
        </div>
      ) : (
      <>
      {/* Profile Header Card */}
      <div className="bg-gradient-to-r from-blue-500 to-purple-600 rounded-xl shadow-lg p-8 text-white">
        <div className="flex items-center gap-6">
          {profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatarUrl} alt="" className="w-24 h-24 rounded-full object-cover bg-white" />
          ) : (
            <div className="w-24 h-24 bg-white rounded-full flex items-center justify-center text-4xl text-blue-600 font-bold">
              {profile.fullname.charAt(0) || "?"}
            </div>
          )}
          <div>
            <h2 className="text-2xl font-bold">{profile.fullname || "—"}</h2>
            {profile.studentCode && <p className="opacity-90">Student Code: {profile.studentCode}</p>}
            {profile.centerName && <p className="opacity-75 text-sm">{profile.centerName}</p>}
            {profile.status && (
              <div className="mt-2 flex gap-2">
                <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  profile.status === "ACTIVE" ? "bg-green-400 text-green-900" : "bg-gray-400 text-gray-900"
                }`}>
                  {profile.status}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Profile Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Personal Information */}
        <div className="bg-white rounded-lg shadow p-6">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <span>📋</span> Personal Information
          </h3>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-gray-500 mb-1">Full Name</label>
              <p className="font-medium">{profile.fullname || "—"}</p>
              {profile.fullnameVi && profile.fullnameVi !== profile.fullname && (
                <p className="text-sm text-gray-600">{profile.fullnameVi}</p>
              )}
            </div>

            <div>
              <label className="block text-sm text-gray-500 mb-1">Email</label>
              <p className="font-medium">{profile.email || "—"}</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-500 mb-1">Date of Birth</label>
                <p className="font-medium">
                  {profile.dateOfBirth ? new Date(profile.dateOfBirth).toLocaleDateString() : "—"}
                </p>
              </div>
              <div>
                <label className="block text-sm text-gray-500 mb-1">Gender</label>
                <p className="font-medium">{profile.gender || "—"}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-500 mb-1">School</label>
                <p className="font-medium">{profile.schoolName || "—"}</p>
              </div>
              <div>
                <label className="block text-sm text-gray-500 mb-1">Grade</label>
                <p className="font-medium">{profile.grade || "—"}</p>
              </div>
            </div>

            <p className="text-xs text-gray-400">
              These details are kept by your centre. Please ask the centre office to correct them.
            </p>
          </div>
        </div>

        {/* Contact details the student can edit */}
        <div className="bg-white rounded-lg shadow p-6">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <span>📞</span> Contact
          </h3>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-gray-500 mb-1">Phone</label>
              {editing ? (
                <input
                  type="tel"
                  maxLength={50}
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              ) : (
                <p className="font-medium">{profile.phone || "—"}</p>
              )}
            </div>
          </div>

          <h3 className="text-lg font-bold mt-6 mb-4 flex items-center gap-2">
            <span>🚨</span> Emergency Contact
          </h3>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-gray-500 mb-1">Contact Name</label>
              {editing ? (
                <input
                  type="text"
                  maxLength={255}
                  value={formData.emergencyContactName}
                  onChange={(e) => setFormData({ ...formData, emergencyContactName: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              ) : (
                <p className="font-medium">{profile.emergencyContactName || "—"}</p>
              )}
            </div>
            <div>
              <label className="block text-sm text-gray-500 mb-1">Contact Phone</label>
              {editing ? (
                <input
                  type="tel"
                  maxLength={50}
                  value={formData.emergencyContactPhone}
                  onChange={(e) => setFormData({ ...formData, emergencyContactPhone: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              ) : (
                <p className="font-medium">{profile.emergencyContactPhone || "—"}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Academic Information */}
      <div className="bg-white rounded-lg shadow p-6">
        <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
          <span>🎓</span> Academic Information
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm text-gray-500 mb-1">Student Code</label>
            <p className="font-medium text-blue-600">{profile.studentCode || "—"}</p>
          </div>
          <div>
            <label className="block text-sm text-gray-500 mb-1">Enrollment Date</label>
            <p className="font-medium">
              {profile.enrollmentDate ? new Date(profile.enrollmentDate).toLocaleDateString() : "—"}
            </p>
          </div>
          {profile.centerName && (
            <div>
              <label className="block text-sm text-gray-500 mb-1">Center</label>
              <p className="font-medium">{profile.centerName}</p>
            </div>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      {editing && (
        <div className="flex justify-end gap-4">
          <button
            onClick={handleCancel}
            className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      )}
      </>
      )}
    </div>
  );
}

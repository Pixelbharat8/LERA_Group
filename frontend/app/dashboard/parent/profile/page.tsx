"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";
import { loadMyChildren, resolveMyParentProfile } from "../../../../lib/parent-context";

/**
 * A parent's details live in two places, and this page shows and saves each where it belongs:
 *  - name, email, phone → the identity USER record (GET/PUT /api/users/me/settings, self-service);
 *  - occupation, company, preferred contact → the ParentProfile row (GET/PUT /api/parents/me).
 * Only fields that exist on those records are shown. The page used to read name/email/phone off
 * the ParentProfile (which has none, so all three were blank) and to save with
 * PUT /api/users/{parent_profiles.id} — the wrong id on an endpoint parents may not call.
 */
interface ProfileData {
  fullname: string;
  email: string;
  phone: string;
  occupation: string;
  company: string;
  preferredContactMethod: string;
  children?: ChildInfo[];
}

type EditableFields = Pick<
  ProfileData,
  "fullname" | "phone" | "occupation" | "company" | "preferredContactMethod"
>;

interface ChildInfo {
  id: string;
  fullname: string;
  studentCode: string;
  className?: string;
}

const CONTACT_METHODS: { value: string; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone call" },
  { value: "sms", label: "SMS" },
  { value: "whatsapp", label: "WhatsApp" },
];

const editableOf = (p: ProfileData): EditableFields => ({
  fullname: p.fullname,
  phone: p.phone,
  occupation: p.occupation,
  company: p.company,
  preferredContactMethod: p.preferredContactMethod,
});

const EMPTY_FORM: EditableFields = {
  fullname: "",
  phone: "",
  occupation: "",
  company: "",
  preferredContactMethod: "",
};

export default function ParentProfilePage() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [formData, setFormData] = useState<EditableFields>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      setLoading(true);
      setLoadError(false);
      // The caller's own user record: { success, data: user }.
      const meResp = await apiFetch("/api/users/me/settings", {}, { silent: true }).catch(() => null);
      const me = meResp && meResp.data ? meResp.data : null;
      const parentData = await resolveMyParentProfile();

      const childRows = await loadMyChildren().catch(() => []);
      const children: ChildInfo[] = childRows.map((s) => ({
        id: s.id,
        fullname: s.fullname || "Student",
        studentCode: s.studentCode || "",
        className: s.className,
      }));

      if (!me) {
        // Without the user record there is no name/email/phone to show or edit safely.
        setProfile(null);
        setLoadError(true);
        return;
      }

      const loaded: ProfileData = {
        fullname: me.fullname || "",
        email: me.email || "",
        phone: me.phone || "",
        occupation: parentData?.occupation || "",
        company: parentData?.company || "",
        preferredContactMethod: parentData?.preferredContactMethod || "",
        children: children.length > 0 ? children : undefined,
      };
      setProfile(loaded);
      setFormData(editableOf(loaded));
    } catch (err) {
      console.error(err);
      setProfile(null);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!profile) return;
    const fullname = formData.fullname.trim();
    if (!fullname) {
      setMessage({ type: "error", text: "Please enter your name." });
      return;
    }

    setSaving(true);
    setMessage(null);

    const userChanged = fullname !== profile.fullname || formData.phone.trim() !== profile.phone;
    const profileChanged =
      formData.occupation.trim() !== profile.occupation ||
      formData.company.trim() !== profile.company ||
      formData.preferredContactMethod !== profile.preferredContactMethod;

    // The two records are saved separately, so each one's outcome is tracked separately: what
    // the server confirmed is applied to the page, what failed is reported and stays in the form.
    let next: ProfileData = profile;
    const failed: string[] = [];

    if (userChanged) {
      try {
        const resp = await apiFetch("/api/users/me/settings", {
          method: "PUT",
          body: JSON.stringify({ fullname, phone: formData.phone.trim() }),
        });
        if (resp && resp.success === false) throw new Error(resp.message || "Update rejected");
        const saved = resp && resp.data ? resp.data : null;
        next = {
          ...next,
          fullname: saved?.fullname ?? fullname,
          phone: saved?.phone ?? formData.phone.trim(),
        };
      } catch (err) {
        console.error(err);
        failed.push("name and phone");
      }
    }

    if (profileChanged) {
      try {
        const saved = await apiFetch("/api/parents/me", {
          method: "PUT",
          body: JSON.stringify({
            occupation: formData.occupation.trim(),
            company: formData.company.trim(),
            preferredContactMethod: formData.preferredContactMethod,
          }),
        });
        next = {
          ...next,
          occupation: saved?.occupation || "",
          company: saved?.company || "",
          preferredContactMethod: saved?.preferredContactMethod || "",
        };
      } catch (err) {
        console.error(err);
        failed.push("work and contact details");
      }
    }

    setProfile(next);
    setSaving(false);

    if (failed.length > 0) {
      // Keep the form open with what the parent typed so nothing is lost.
      setMessage({
        type: "error",
        text: `Could not save your ${failed.join(" or ")}. Please try again.`,
      });
      return;
    }
    setFormData(editableOf(next));
    setEditing(false);
    if (userChanged || profileChanged) {
      setMessage({ type: "success", text: "Profile updated successfully!" });
    }
  };

  const handleCancel = () => {
    setFormData(profile ? editableOf(profile) : EMPTY_FORM);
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

  const inputClass =
    "w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500";
  const contactLabel = (value: string) =>
    CONTACT_METHODS.find((m) => m.value === value.toLowerCase())?.label || value;
  const workLine = [profile?.occupation, profile?.company].filter(Boolean).join(" • ");

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
          <Link href="/dashboard/parent" className="hover:text-blue-600">Dashboard</Link>
          <span>/</span>
          <span className="text-gray-900">My Profile</span>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">👤 My Profile</h1>
            <p className="text-gray-500 mt-1">View and manage your personal information</p>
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

      {loadError && (
        <div className="p-4 rounded-lg bg-red-50 text-red-800 border border-red-200">
          We could not load your profile.{" "}
          <button onClick={fetchProfile} className="underline font-medium">Try again</button>
        </div>
      )}

      {profile && (
        <>
          {/* Profile Header Card */}
          <div className="bg-gradient-to-r from-purple-500 to-indigo-600 rounded-xl shadow-lg p-8 text-white">
            <div className="flex items-center gap-6">
              <div className="w-24 h-24 bg-white rounded-full flex items-center justify-center text-4xl text-purple-600 font-bold">
                {profile.fullname.charAt(0) || "P"}
              </div>
              <div>
                <h2 className="text-2xl font-bold">{profile.fullname || "—"}</h2>
                {workLine && <p className="opacity-90">{workLine}</p>}
                <div className="mt-2 flex gap-2">
                  <span className="px-3 py-1 bg-white/20 rounded-full text-xs font-semibold">
                    👶 {profile.children?.length || 0} Children
                  </span>
                </div>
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
                  {editing ? (
                    <input
                      type="text"
                      value={formData.fullname}
                      onChange={(e) => setFormData({ ...formData, fullname: e.target.value })}
                      className={inputClass}
                    />
                  ) : (
                    <p className="font-medium">{profile.fullname || "—"}</p>
                  )}
                </div>

                <div>
                  <label className="block text-sm text-gray-500 mb-1">Email</label>
                  <p className="font-medium">{profile.email || "—"}</p>
                  <p className="text-xs text-gray-400">Email cannot be changed here — please ask the centre office.</p>
                </div>

                <div>
                  <label className="block text-sm text-gray-500 mb-1">Phone</label>
                  {editing ? (
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className={inputClass}
                    />
                  ) : (
                    <p className="font-medium">{profile.phone || "—"}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Work & contact preference */}
            <div className="bg-white rounded-lg shadow p-6">
              <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                <span>💼</span> Work &amp; Contact Preference
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-500 mb-1">Occupation</label>
                  {editing ? (
                    <input
                      type="text"
                      value={formData.occupation}
                      onChange={(e) => setFormData({ ...formData, occupation: e.target.value })}
                      className={inputClass}
                    />
                  ) : (
                    <p className="font-medium">{profile.occupation || "—"}</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-500 mb-1">Company</label>
                  {editing ? (
                    <input
                      type="text"
                      value={formData.company}
                      onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                      className={inputClass}
                    />
                  ) : (
                    <p className="font-medium">{profile.company || "—"}</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-500 mb-1">Preferred way to be contacted</label>
                  {editing ? (
                    <select
                      value={formData.preferredContactMethod.toLowerCase()}
                      onChange={(e) => setFormData({ ...formData, preferredContactMethod: e.target.value })}
                      className={inputClass}
                    >
                      <option value="">No preference</option>
                      {CONTACT_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  ) : (
                    <p className="font-medium">
                      {profile.preferredContactMethod ? contactLabel(profile.preferredContactMethod) : "—"}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Children Information */}
      {profile?.children && profile.children.length > 0 && (
        <div className="bg-white rounded-lg shadow p-6">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <span>👶</span> My Children
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {profile.children.map((child) => (
              <Link
                key={child.id}
                href={`/dashboard/parent/children?studentId=${child.id}`}
                className="block p-4 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-bold">
                    {(child.fullname || "?").charAt(0)}
                  </div>
                  <div>
                    <div className="font-semibold">{child.fullname}</div>
                    <div className="text-sm text-gray-500">{child.studentCode}</div>
                    {child.className && (
                      <div className="text-xs text-gray-400">{child.className}</div>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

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
    </div>
  );
}

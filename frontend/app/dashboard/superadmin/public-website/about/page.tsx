"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../../lib/api";

// Exactly the keys the public About page reads from /api/cms-settings/map/about (and the same
// ones Chairman → Website Content → About writes), so both editors edit the same content.
interface AboutSettings {
  about_hero_title_en: string;
  about_hero_title_vi: string;
  about_hero_desc_en: string;
  about_hero_desc_vi: string;
  about_story_title_en: string;
  about_story_title_vi: string;
  about_story_desc_en: string;
  about_story_desc_vi: string;
  about_mission_title_en: string;
  about_mission_title_vi: string;
  about_mission_desc_en: string;
  about_mission_desc_vi: string;
  about_vision_title_en: string;
  about_vision_title_vi: string;
  about_vision_desc_en: string;
  about_vision_desc_vi: string;
  stats_students: string;
  stats_teachers: string;
  stats_centers: string;
  stats_satisfaction: string;
}

// Keys this editor wrote before, which no public page reads. Used once, on load, to carry text
// already typed here over to the key that is read. The old stat counts are deliberately not
// carried over: the public tiles are captioned "Students per class", "Qualified teachers",
// "Aligned curriculum", "Welcoming ages from", so an old "5000+" would be published as
// "5000+ Students per class".
const LEGACY_KEYS: Partial<Record<keyof AboutSettings, string>> = {
  about_hero_title_en: "about_title_en",
  about_hero_title_vi: "about_title_vi",
  about_hero_desc_en: "about_description_en",
  about_hero_desc_vi: "about_description_vi",
  about_story_desc_en: "about_history_en",
  about_story_desc_vi: "about_history_vi",
  about_mission_desc_en: "about_mission_en",
  about_mission_desc_vi: "about_mission_vi",
  about_vision_desc_en: "about_vision_en",
  about_vision_desc_vi: "about_vision_vi",
};

/**
 * This is the public site's leadership team, stored in `leadership_team` and served by
 * /api/leadership-members — which is what the public About page reads.
 *
 * Every call here used to go to /api/team-members, which is the SPORTS TEAM ROSTER
 * (team_id, student_id, jersey_number, goals_scored). Both of those columns are NOT NULL, so
 * adding a leader was rejected outright; the list above it rendered sports roster rows as
 * blank names and roles; and had anything saved, the public About page would never have shown
 * it, because it reads a different table.
 */
interface LeadershipMember {
  id: string;
  name: string;
  nameVi?: string;
  role: string;
  roleVi?: string;
  bio: string;
  bioVi?: string;
  imageUrl?: string;
  displayOrder: number;
  isActive: boolean;
}

export default function AboutPageEditor() {
  const [activeTab, setActiveTab] = useState<"content" | "stats" | "team" | "preview">("content");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  // Defaults are the public About page's own fallbacks: Save writes every field.
  const [settings, setSettings] = useState<AboutSettings>({
    about_hero_title_en: "About LERA Academy",
    about_hero_title_vi: "Về LERA Academy",
    about_hero_desc_en: "Empowering learners with English skills for global success",
    about_hero_desc_vi: "Trao quyền cho người học với kỹ năng tiếng Anh để thành công toàn cầu",
    about_story_title_en: "Our Story",
    about_story_title_vi: "Câu chuyện của chúng tôi",
    about_story_desc_en: "Founded in 2020, LERA Academy has been dedicated to providing high-quality English education combining modern AI technology with experienced native teachers.",
    about_story_desc_vi: "Được thành lập năm 2020, LERA Academy đã cống hiến cho việc cung cấp giáo dục tiếng Anh chất lượng cao kết hợp công nghệ AI hiện đại với giáo viên bản ngữ giàu kinh nghiệm.",
    about_mission_title_en: "Our Mission",
    about_mission_title_vi: "Sứ mệnh của chúng tôi",
    about_mission_desc_en: "To make English learning accessible, engaging, and effective for learners of all ages through innovative teaching methods.",
    about_mission_desc_vi: "Làm cho việc học tiếng Anh trở nên dễ tiếp cận, hấp dẫn và hiệu quả cho người học ở mọi lứa tuổi thông qua các phương pháp giảng dạy sáng tạo.",
    about_vision_title_en: "Our Vision",
    about_vision_title_vi: "Tầm nhìn của chúng tôi",
    about_vision_desc_en: "To become the leading English education center in Vietnam, nurturing confident global citizens.",
    about_vision_desc_vi: "Trở thành trung tâm giáo dục tiếng Anh hàng đầu Việt Nam, nuôi dưỡng công dân toàn cầu tự tin.",
    stats_students: "≤12",
    stats_teachers: "100%",
    stats_centers: "Cambridge",
    stats_satisfaction: "2.5+",
  });

  const [teamMembers, setTeamMembers] = useState<LeadershipMember[]>([]);
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMember, setNewMember] = useState<Partial<LeadershipMember>>({
    name: "",
    role: "",
    bio: "",
    imageUrl: "",
    isActive: true,
  });

  useEffect(() => {
    fetchSettings();
    fetchTeamMembers();
  }, []);

  const fetchSettings = async () => {
    try {
      const data = await apiFetch("/api/cms-settings/map/about");
      if (data && Object.keys(data).length > 0) {
        setSettings(prev => {
          const next = { ...prev };
          (Object.keys(prev) as (keyof AboutSettings)[]).forEach((key) => {
            const legacy = LEGACY_KEYS[key];
            const value = data[key] || (legacy ? data[legacy] : "");
            if (value) next[key] = value;
          });
          return next;
        });
      }
    } catch (err) {
      console.log("Using default about settings");
    } finally {
      setLoading(false);
    }
  };

  const fetchTeamMembers = async () => {
    try {
      const data = await apiFetch("/api/leadership-members");
      if (Array.isArray(data)) {
        setTeamMembers(data);
      }
    } catch (err) {
      console.log("No team members found");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage("");
    try {
      const settingsToSave = Object.entries(settings).map(([key, value]) => ({
        settingKey: key,
        settingValue: value || "",
        category: "about",
      }));

      await apiFetch("/api/cms-settings/batch", {
        method: "POST",
        body: JSON.stringify(settingsToSave),
      });

      setMessage("✅ About page saved successfully!");
    } catch (err: any) {
      setMessage("❌ Error saving: " + err.message);
    } finally {
      setSaving(false);
      setTimeout(() => setMessage(""), 3000);
    }
  };

  const handleAddMember = async () => {
    try {
      const member = await apiFetch("/api/leadership-members", {
        method: "POST",
        body: JSON.stringify({
          ...newMember,
          displayOrder: teamMembers.length + 1,
        }),
      });
      setTeamMembers([...teamMembers, member]);
      setNewMember({ name: "", role: "", bio: "", imageUrl: "", isActive: true });
      setShowAddMember(false);
      setMessage("✅ Team member added!");
    } catch (err: any) {
      setMessage("❌ Error: " + err.message);
    }
  };

  const handleDeleteMember = async (id: string) => {
    if (!confirm("Delete this team member?")) return;
    try {
      await apiFetch(`/api/leadership-members/${id}`, { method: "DELETE" });
      setTeamMembers(teamMembers.filter(m => m.id !== id));
      setMessage("✅ Team member deleted!");
    } catch (err: any) {
      setMessage("❌ Error: " + err.message);
    }
  };

  const updateSetting = (key: keyof AboutSettings, value: string) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
            <Link href="/dashboard/superadmin" className="hover:text-blue-600">Dashboard</Link>
            <span>/</span>
            <Link href="/dashboard/superadmin/public-website" className="hover:text-blue-600">Public Website</Link>
            <span>/</span>
            <span className="text-gray-900">About Page</span>
          </div>
          <h1 className="text-3xl font-bold text-gray-900">ℹ️ About Page Editor</h1>
          <p className="text-gray-500">Edit the About Us page content, mission, vision, and team</p>
        </div>
        <div className="flex items-center gap-3">
          {message && <span className={message.includes("✅") ? "text-green-600" : "text-red-600"}>{message}</span>}
          <Link href="/about" target="_blank" className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">
            👁 Preview
          </Link>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "⏳ Saving..." : "💾 Save Changes"}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-xl shadow-sm">
        <div className="border-b">
          <nav className="flex gap-4 px-6">
            {[
              { id: "content", label: "📝 Content" },
              { id: "stats", label: "📊 Statistics" },
              { id: "team", label: "👥 Team" },
              { id: "preview", label: "👁 Preview" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`py-4 px-2 border-b-2 font-medium transition-colors ${
                  activeTab === tab.id ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="p-6">
          {/* Content Tab */}
          {activeTab === "content" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Title (English)</label>
                  <input
                    type="text"
                    value={settings.about_hero_title_en}
                    onChange={(e) => updateSetting("about_hero_title_en", e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Title (Vietnamese)</label>
                  <input
                    type="text"
                    value={settings.about_hero_title_vi}
                    onChange={(e) => updateSetting("about_hero_title_vi", e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Description (English)</label>
                <textarea
                  value={settings.about_hero_desc_en}
                  onChange={(e) => updateSetting("about_hero_desc_en", e.target.value)}
                  rows={4}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Description (Vietnamese)</label>
                <textarea
                  value={settings.about_hero_desc_vi}
                  onChange={(e) => updateSetting("about_hero_desc_vi", e.target.value)}
                  rows={4}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">🎯 Mission (English)</label>
                  <textarea
                    value={settings.about_mission_desc_en}
                    onChange={(e) => updateSetting("about_mission_desc_en", e.target.value)}
                    rows={3}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">🎯 Mission (Vietnamese)</label>
                  <textarea
                    value={settings.about_mission_desc_vi}
                    onChange={(e) => updateSetting("about_mission_desc_vi", e.target.value)}
                    rows={3}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">🔭 Vision (English)</label>
                  <textarea
                    value={settings.about_vision_desc_en}
                    onChange={(e) => updateSetting("about_vision_desc_en", e.target.value)}
                    rows={3}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">🔭 Vision (Vietnamese)</label>
                  <textarea
                    value={settings.about_vision_desc_vi}
                    onChange={(e) => updateSetting("about_vision_desc_vi", e.target.value)}
                    rows={3}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">📜 Our Story (English)</label>
                <textarea
                  value={settings.about_story_desc_en}
                  onChange={(e) => updateSetting("about_story_desc_en", e.target.value)}
                  rows={4}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">📜 Our Story (Vietnamese)</label>
                <textarea
                  value={settings.about_story_desc_vi}
                  onChange={(e) => updateSetting("about_story_desc_vi", e.target.value)}
                  rows={4}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          )}

          {/* Stats Tab */}
          {activeTab === "stats" && (
            <div className="space-y-6">
              <p className="text-gray-600">These four values are shown on the public About page, each above the caption given here.</p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <div className="bg-blue-50 rounded-lg p-4">
                  <label className="block text-sm font-medium text-blue-700 mb-2">Welcoming ages from</label>
                  <input
                    type="text"
                    value={settings.stats_satisfaction}
                    onChange={(e) => updateSetting("stats_satisfaction", e.target.value)}
                    className="w-full px-4 py-2 border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="bg-green-50 rounded-lg p-4">
                  <label className="block text-sm font-medium text-green-700 mb-2">Students per class</label>
                  <input
                    type="text"
                    value={settings.stats_students}
                    onChange={(e) => updateSetting("stats_students", e.target.value)}
                    className="w-full px-4 py-2 border border-green-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  />
                </div>
                <div className="bg-purple-50 rounded-lg p-4">
                  <label className="block text-sm font-medium text-purple-700 mb-2">Qualified teachers</label>
                  <input
                    type="text"
                    value={settings.stats_teachers}
                    onChange={(e) => updateSetting("stats_teachers", e.target.value)}
                    className="w-full px-4 py-2 border border-purple-300 rounded-lg focus:ring-2 focus:ring-purple-500"
                  />
                </div>
                <div className="bg-orange-50 rounded-lg p-4">
                  <label className="block text-sm font-medium text-orange-700 mb-2">Aligned curriculum</label>
                  <input
                    type="text"
                    value={settings.stats_centers}
                    onChange={(e) => updateSetting("stats_centers", e.target.value)}
                    className="w-full px-4 py-2 border border-orange-300 rounded-lg focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Team Tab */}
          {activeTab === "team" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">Leadership Team</h3>
                <button
                  onClick={() => setShowAddMember(true)}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                >
                  ➕ Add Member
                </button>
              </div>

              {showAddMember && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1">Name</label>
                      <input
                        type="text"
                        value={newMember.name || ""}
                        onChange={(e) => setNewMember({ ...newMember, name: e.target.value })}
                        className="w-full px-3 py-2 border rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Role/Position</label>
                      <input
                        type="text"
                        value={newMember.role || ""}
                        onChange={(e) => setNewMember({ ...newMember, role: e.target.value })}
                        className="w-full px-3 py-2 border rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium mb-1">Bio</label>
                      <textarea
                        value={newMember.bio || ""}
                        onChange={(e) => setNewMember({ ...newMember, bio: e.target.value })}
                        rows={2}
                        className="w-full px-3 py-2 border rounded-lg"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium mb-1">Photo URL</label>
                      <input
                        type="url"
                        value={newMember.imageUrl || ""}
                        onChange={(e) => setNewMember({ ...newMember, imageUrl: e.target.value })}
                        className="w-full px-3 py-2 border rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={handleAddMember} className="px-4 py-2 bg-green-600 text-white rounded-lg">
                      ✓ Add Member
                    </button>
                    <button onClick={() => setShowAddMember(false)} className="px-4 py-2 bg-gray-200 rounded-lg">
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {teamMembers.length === 0 ? (
                  <p className="text-gray-500 col-span-full text-center py-8">No team members yet.</p>
                ) : (
                  teamMembers.map((member) => (
                    <div key={member.id} className="bg-gray-50 rounded-lg p-4">
                      <div className="flex items-start gap-4">
                        <div className="w-16 h-16 bg-gray-300 rounded-full flex items-center justify-center text-2xl">
                          {member.imageUrl ? (
                            <img src={member.imageUrl} alt={member.name} className="w-full h-full rounded-full object-cover" />
                          ) : (
                            "👤"
                          )}
                        </div>
                        <div className="flex-1">
                          <h4 className="font-bold">{member.name}</h4>
                          <p className="text-sm text-blue-600">{member.role}</p>
                          <p className="text-sm text-gray-600 mt-1 line-clamp-2">{member.bio}</p>
                        </div>
                        <button
                          onClick={() => handleDeleteMember(member.id)}
                          className="text-red-600 hover:text-red-800"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Preview Tab */}
          {activeTab === "preview" && (
            <div className="bg-gray-100 rounded-lg p-6">
              <div className="dash-card p-8 max-w-3xl mx-auto">
                <h1 className="text-3xl font-bold text-gray-900 mb-2">{settings.about_hero_title_en}</h1>
                <p className="text-gray-700 mb-8">{settings.about_hero_desc_en}</p>

                <div className="grid grid-cols-2 gap-6 mb-8">
                  <div className="bg-blue-50 rounded-lg p-4">
                    <h3 className="font-bold text-blue-900 mb-2">🎯 Mission</h3>
                    <p className="text-sm text-gray-700">{settings.about_mission_desc_en}</p>
                  </div>
                  <div className="bg-green-50 rounded-lg p-4">
                    <h3 className="font-bold text-green-900 mb-2">🔭 Vision</h3>
                    <p className="text-sm text-gray-700">{settings.about_vision_desc_en}</p>
                  </div>
                </div>

                <div className="flex justify-center gap-8 py-6 border-t border-b">
                  <div className="text-center">
                    <div className="text-3xl font-bold text-blue-600">{settings.stats_satisfaction}</div>
                    <div className="text-sm text-gray-500">Welcoming ages from</div>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-bold text-green-600">{settings.stats_students}</div>
                    <div className="text-sm text-gray-500">Students per class</div>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-bold text-purple-600">{settings.stats_teachers}</div>
                    <div className="text-sm text-gray-500">Qualified teachers</div>
                  </div>
                  <div className="text-center">
                    <div className="text-3xl font-bold text-orange-600">{settings.stats_centers}</div>
                    <div className="text-sm text-gray-500">Aligned curriculum</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

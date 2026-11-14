"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "../../../lib/api";
import { useLanguage } from "../../context/LanguageContext";

export default function SettingsPage() {
  const { language: currentLang, setLanguage } = useLanguage();
  const [saving, setSaving] = useState(false);
  // Only settings with real storage/behaviour live here: password (identity service) and
  // interface language (LanguageContext, kept in this browser). Notification toggles, 2FA and
  // timezone were removed — nothing stored or honoured them.
  const [activeTab, setActiveTab] = useState("security");
  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  const isVietnamese = currentLang === "VI";

  const t = {
    title: isVietnamese ? "Cài Đặt" : "Settings",
    security: isVietnamese ? "Bảo Mật" : "Security",
    preferences: isVietnamese ? "Tùy Chọn" : "Preferences",
    changePassword: isVietnamese ? "Đổi Mật Khẩu" : "Change Password",
    currentPassword: isVietnamese ? "Mật khẩu hiện tại" : "Current Password",
    newPassword: isVietnamese ? "Mật khẩu mới" : "New Password",
    confirmPassword: isVietnamese ? "Xác nhận mật khẩu mới" : "Confirm New Password",
    language: isVietnamese ? "Ngôn ngữ" : "Language",
    languageNote: isVietnamese
      ? "Ngôn ngữ được lưu trên thiết bị này và áp dụng ngay."
      : "Language is saved on this device and applies immediately.",
    saving: isVietnamese ? "Đang lưu..." : "Saving...",
    updatePassword: isVietnamese ? "Cập Nhật Mật Khẩu" : "Update Password",
    passwordUpdated: isVietnamese ? "Mật khẩu đã được cập nhật!" : "Password updated successfully!",
    passwordMismatch: isVietnamese ? "Mật khẩu không khớp" : "Passwords do not match",
    passwordTooShort: isVietnamese ? "Mật khẩu phải có ít nhất 8 ký tự" : "Password must be at least 8 characters",
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");
    setPasswordSuccess(false);

    if (passwordData.newPassword.length < 8) {
      setPasswordError(t.passwordTooShort);
      return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setPasswordError(t.passwordMismatch);
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/api/users/me/change-password", {
        method: "PUT",
        body: JSON.stringify({
          currentPassword: passwordData.currentPassword,
          newPassword: passwordData.newPassword,
        }),
      });
      setPasswordSuccess(true);
      setPasswordData({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (error: any) {
      setPasswordError(error?.message || "Failed to update password");
    } finally {
      setSaving(false);
    }
  };

  const handleLanguageChange = (lang: string) => {
    setLanguage(lang as "EN" | "VI");
  };

  const tabs = [
    { id: "security", label: t.security, icon: "🔐" },
    { id: "preferences", label: t.preferences, icon: "⚙️" },
  ];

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

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Sidebar Tabs */}
        <div className="lg:col-span-1">
          <div className="bg-white rounded-xl shadow-sm p-4 space-y-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg text-left transition-colors ${
                  activeTab === tab.id
                    ? "bg-blue-50 text-blue-700 font-medium"
                    : "text-gray-700 hover:bg-gray-50"
                }`}
              >
                <span className="text-xl">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="lg:col-span-3">
          {/* Security Tab */}
          {activeTab === "security" && (
            <div className="space-y-6">
              {/* Change Password */}
              <div className="bg-white rounded-xl shadow-sm p-6">
                <h2 className="text-xl font-semibold text-gray-900 mb-6">{t.changePassword}</h2>
                
                {passwordError && (
                  <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
                    {passwordError}
                  </div>
                )}
                
                {passwordSuccess && (
                  <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-lg text-green-700">
                    {t.passwordUpdated}
                  </div>
                )}

                <form onSubmit={handleChangePassword} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{t.currentPassword}</label>
                    <input
                      type="password"
                      value={passwordData.currentPassword}
                      onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{t.newPassword}</label>
                    <input
                      type="password"
                      value={passwordData.newPassword}
                      onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">{t.confirmPassword}</label>
                    <input
                      type="password"
                      value={passwordData.confirmPassword}
                      onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50"
                  >
                    {saving ? t.saving : t.updatePassword}
                  </button>
                </form>
              </div>

            </div>
          )}

          {/* Preferences Tab */}
          {activeTab === "preferences" && (
            <div className="bg-white rounded-xl shadow-sm p-6 space-y-6">
              <h2 className="text-xl font-semibold text-gray-900">{t.preferences}</h2>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">{t.language}</label>
                <select
                  value={currentLang}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                >
                  <option value="EN">English</option>
                  <option value="VI">Tiếng Việt</option>
                </select>
              </div>

              <p className="text-sm text-gray-500">{t.languageNote}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState, useEffect } from "react";
import Cookies from "js-cookie";
import { apiFetch } from "@/lib/api";

// Shapes mirror SocialController.toPostMap / toEventMap (flat fields, ISO date strings).
interface Post {
  id: string;
  authorId?: string | null;
  authorName?: string | null;
  authorAvatar?: string | null;
  content?: string | null;
  imageUrl?: string | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  createdAt?: string | null;
}

interface Event {
  id: string;
  title?: string | null;
  date?: string | null;
  location?: string | null;
  attendees?: number | null;
}

const parseDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const initialOf = (name?: string | null) => (name && name.trim() ? name.trim().charAt(0).toUpperCase() : "?");

export default function SocialPage() {
  const [language, setLanguage] = useState("EN");
  const [posts, setPosts] = useState<Post[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [newPostContent, setNewPostContent] = useState("");
  const [activeTab, setActiveTab] = useState<"feed" | "events">("feed");
  const [isLoading, setIsLoading] = useState(true);
  // The backend keeps a plain like counter with no per-user record, so a like cannot be
  // undone or remembered across reloads. Track only what this session has liked, to stop
  // the same click being counted twice.
  const [likedThisSession, setLikedThisSession] = useState<Set<string>>(new Set());
  const [postError, setPostError] = useState("");
  const [isPosting, setIsPosting] = useState(false);

  useEffect(() => {
    const savedLang = Cookies.get("language");
    if (savedLang) setLanguage(savedLang);
    fetchPosts();
    fetchEvents();
  }, []);

  const fetchPosts = async () => {
    setIsLoading(true);
    try {
      const data = await apiFetch("/api/social/posts");
      if (Array.isArray(data) && data.length > 0) {
        setPosts(data);
      } else {
        setPosts([]);
      }
    } catch {
      setPosts([]);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchEvents = async () => {
    try {
      const data = await apiFetch("/api/social/events");
      if (Array.isArray(data) && data.length > 0) {
        setEvents(data);
      } else {
        setEvents([]);
      }
    } catch {
      setEvents([]);
    }
  };

  const handleLike = async (postId: string) => {
    if (likedThisSession.has(postId)) return;
    setLikedThisSession(prev => new Set(prev).add(postId));
    try {
      const res: any = await apiFetch(`/api/social/posts/${postId}/like`, { method: "POST" });
      const likes = typeof res?.likes === "number" ? res.likes : null;
      setPosts(prev => prev.map(post =>
        post.id === postId ? { ...post, likes: likes ?? (post.likes ?? 0) + 1 } : post
      ));
    } catch {
      // The like was not recorded — let the user try again.
      setLikedThisSession(prev => {
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
    }
  };

  const handleCreatePost = async () => {
    const content = newPostContent.trim();
    if (!content || isPosting) return;
    setIsPosting(true);
    setPostError("");
    try {
      // The server sets the author from the signed-in user; show what it actually saved.
      const created: any = await apiFetch("/api/social/posts", {
        method: "POST",
        body: JSON.stringify({ content })
      });
      if (created?.id) setPosts(prev => [created as Post, ...prev]);
      else await fetchPosts();
      setNewPostContent("");
    } catch (e: any) {
      setPostError(e?.message || (language === "VI" ? "Không đăng được bài viết." : "Could not publish the post."));
    } finally {
      setIsPosting(false);
    }
  };

  const formatTime = (value?: string | null) => {
    const date = parseDate(value);
    if (!date) return "";
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (minutes < 1) return language === "VI" ? "Vừa xong" : "Just now";
    if (minutes < 60) return `${minutes}m ${language === "VI" ? "trước" : "ago"}`;
    if (hours < 24) return `${hours}h ${language === "VI" ? "trước" : "ago"}`;
    if (days < 7) return `${days}d ${language === "VI" ? "trước" : "ago"}`;
    return date.toLocaleDateString();
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">
          {language === "VI" ? "🌐 Cộng Đồng" : "🌐 Community"}
        </h1>
        <p className="text-gray-600 mt-1">
          {language === "VI"
            ? "Kết nối với bạn bè, giáo viên và nhà trường"
            : "Connect with friends, teachers, and school"}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-4 mb-6 border-b border-gray-200">
        {[
          { id: "feed", label: language === "VI" ? "Bảng tin" : "Feed", icon: "📰" },
          { id: "events", label: language === "VI" ? "Sự kiện" : "Events", icon: "📅" }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-4 py-2 -mb-px flex items-center gap-2 transition-colors ${
              activeTab === tab.id
                ? "border-b-2 border-blue-600 text-blue-600"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            <span>{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-4">
          {activeTab === "feed" && (
            <>
              {/* Create Post */}
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center text-white font-medium">
                    Y
                  </div>
                  <div className="flex-1">
                    <textarea
                      value={newPostContent}
                      onChange={(e) => setNewPostContent(e.target.value)}
                      placeholder={language === "VI" ? "Bạn đang nghĩ gì?" : "What's on your mind?"}
                      rows={3}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex items-center justify-between mt-3">
                      <div className="flex gap-2">
                        <button className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg transition-colors">
                          📷
                        </button>
                        <button className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg transition-colors">
                          📎
                        </button>
                        <button className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg transition-colors">
                          📍
                        </button>
                      </div>
                      <button
                        onClick={handleCreatePost}
                        disabled={!newPostContent.trim() || isPosting}
                        className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
                      >
                        {language === "VI" ? "Đăng" : "Post"}
                      </button>
                    </div>
                    {postError && <p className="mt-2 text-sm text-red-600">{postError}</p>}
                  </div>
                </div>
              </div>

              {/* Posts */}
              {isLoading ? (
                <div className="text-center py-8 text-gray-500">
                  {language === "VI" ? "Đang tải..." : "Loading..."}
                </div>
              ) : (
                posts.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  {language === "VI" ? "Chưa có bài đăng nào." : "No posts yet."}
                </div>
                ) : posts.map(post => (
                  <div
                    key={post.id}
                    className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden"
                  >
                    <div className="p-4">
                      {/* Post Header */}
                      <div className="flex items-start justify-between">
                        <div className="flex gap-3">
                          <div className="w-10 h-10 rounded-full flex items-center justify-center text-white font-medium bg-gray-500 overflow-hidden">
                            {post.authorAvatar && /^(https?:)?\//.test(post.authorAvatar) ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={post.authorAvatar} alt="" className="w-full h-full object-cover" />
                            ) : (
                              initialOf(post.authorName)
                            )}
                          </div>
                          <div>
                            <span className="font-medium text-gray-900">
                              {post.authorName || (language === "VI" ? "Không rõ tác giả" : "Unknown author")}
                            </span>
                            <p className="text-sm text-gray-500">{formatTime(post.createdAt)}</p>
                          </div>
                        </div>
                      </div>

                      {/* Post Content */}
                      <p className="mt-3 text-gray-900 whitespace-pre-wrap">{post.content}</p>

                      {/* Post Actions */}
                      <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between">
                        <div className="flex gap-4">
                          <button
                            onClick={() => handleLike(post.id)}
                            disabled={likedThisSession.has(post.id)}
                            title={language === "VI" ? "Thích" : "Like"}
                            className={`flex items-center gap-1 text-sm transition-colors ${
                              likedThisSession.has(post.id) ? "text-red-500 cursor-default" : "text-gray-500 hover:text-red-500"
                            }`}
                          >
                            <span>👍</span>
                            <span>{post.likes ?? 0}</span>
                          </button>
                          <span className="flex items-center gap-1 text-sm text-gray-500" title="Comments">
                            <span>💬</span>
                            <span>{post.comments ?? 0}</span>
                          </span>
                          <span className="flex items-center gap-1 text-sm text-gray-500" title="Shares">
                            <span>🔄</span>
                            <span>{post.shares ?? 0}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {activeTab === "events" && (
            <div className="space-y-4">
              {events.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  {language === "VI" ? "Chưa có sự kiện nào." : "No events yet."}
                </div>
              )}
              {events.map(event => {
                const eventDate = parseDate(event.date);
                return (
                <div key={event.id} className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                  <div className="flex gap-4">
                    <div className="w-16 h-16 bg-blue-100 rounded-xl flex flex-col items-center justify-center text-blue-600">
                      <span className="text-sm font-medium">
                        {eventDate ? eventDate.toLocaleDateString(language === "VI" ? "vi-VN" : "en-US", { month: "short" }) : ""}
                      </span>
                      <span className="text-xl font-bold">{eventDate ? eventDate.getDate() : "—"}</span>
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold text-gray-900">{event.title}</h3>
                      {event.location && <p className="text-sm text-gray-500 mt-1">📍 {event.location}</p>}
                      <p className="text-sm text-gray-500">👥 {event.attendees ?? 0} {language === "VI" ? "người tham gia" : "attendees"}</p>
                    </div>
                    <button className="px-4 py-2 h-fit bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">
                      {language === "VI" ? "Tham gia" : "Join"}
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          {/* Quick Stats */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
            <h2 className="font-semibold text-gray-900 mb-4">
              {language === "VI" ? "Thống kê của bạn" : "Your Stats"}
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center p-3 bg-blue-50 rounded-lg">
                <div className="text-2xl font-bold text-blue-600">{posts.length}</div>
                <div className="text-xs text-gray-600">{language === "VI" ? "Bài đăng" : "Posts"}</div>
              </div>
              <div className="text-center p-3 bg-green-50 rounded-lg">
                <div className="text-2xl font-bold text-green-600">{events.length}</div>
                <div className="text-xs text-gray-600">{language === "VI" ? "Sự kiện" : "Events"}</div>
              </div>
            </div>
          </div>

          {/* Upcoming Events */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
            <h2 className="font-semibold text-gray-900 mb-4">
              {language === "VI" ? "Sự kiện sắp tới" : "Upcoming Events"}
            </h2>
            <div className="space-y-3">
              {events.slice(0, 3).map(event => {
                const eventDate = parseDate(event.date);
                return (
                <div key={event.id} className="flex items-center gap-3 p-2 hover:bg-gray-50 rounded-lg transition-colors">
                  <div className="w-10 h-10 bg-blue-100 rounded-lg flex flex-col items-center justify-center text-blue-600 text-xs">
                    <span className="font-bold">{eventDate ? eventDate.getDate() : "—"}</span>
                    <span>{eventDate ? eventDate.toLocaleDateString(language === "VI" ? "vi-VN" : "en-US", { month: "short" }) : ""}</span>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-900">{event.title}</p>
                    <p className="text-xs text-gray-500">{event.location}</p>
                  </div>
                </div>
                );
              })}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

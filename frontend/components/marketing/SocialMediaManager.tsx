"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Cookies from "js-cookie";
import { apiFetch } from "@/lib/api";

interface SocialPlatform {
  id: string;            // slug, e.g. "facebook"
  realId?: string;       // backend UUID (needed for connect/sync)
  name: string;
  icon: string;
  color: string;
  url: string;
  enabled: boolean;
  followers?: string;
  engagement?: string;
  connected?: boolean;   // live: has a stored access token
  pageId?: string;
  followerCount?: number; // live follower count from last sync
  lastSyncAt?: string;
  growthRate?: number | null; // % follower change vs the previous sync (backend-computed)
}

interface SocialPixel {
  id: string;
  platform: string;
  pixelId: string;
  enabled: boolean;
}

interface SocialPost {
  id: string;
  title?: string;
  content?: string;
  contentType?: string;
  platforms?: string[];
  status?: string;
  scheduledAt?: string;
  publishedAt?: string;
  createdAt?: string;
  publishError?: string | null;
}

// What the social_media_service allows (SocialMediaSecurity.assertOrgWideMutate): only these
// roles may create, schedule, publish or connect. Other roles that can open this screen are
// read-only there, so the write controls are hidden for them instead of failing on click.
const WRITE_ROLES = ["SUPER_ADMIN", "SUPERADMIN", "CHAIRMAN", "CEO", "DIRECTOR"];

type Access = "ok" | "denied" | "error";

function readRole(): string {
  try {
    const ud = Cookies.get("userData");
    if (ud) {
      const u = JSON.parse(ud);
      const r = String(u.roleName || u.role?.name || u.role || "").toUpperCase();
      if (r) return r;
    }
  } catch {
    /* fall through */
  }
  return String(Cookies.get("actualRole") || "").toUpperCase();
}

const errStatus = (e: unknown): number | undefined => (e as { status?: number } | null)?.status;
const errMessage = (e: unknown, fallback: string): string =>
  e instanceof Error && e.message ? e.message : fallback;

const PLATFORM_OPTIONS = ["Facebook", "Instagram", "TikTok", "YouTube", "LinkedIn", "Zalo"];

export default function SocialMediaManager({ backHref = "/dashboard/chairman/marketing" }: { backHref?: string }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<"posts" | "platforms" | "pixels" | "sharing">("posts");
  // Live connect/sync state
  const [connectForm, setConnectForm] = useState<{ id: string; pageId: string; token: string } | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);

  // Company posts (compose + list)
  const emptyPost = { title: "", content: "", contentType: "post", platforms: [] as string[], hashtags: "", mediaUrl: "", linkUrl: "", scheduledAt: "" };
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [showCompose, setShowCompose] = useState(false);
  const [savingPost, setSavingPost] = useState(false);
  const [postError, setPostError] = useState("");
  const [postForm, setPostForm] = useState(emptyPost);

  const [postsAccess, setPostsAccess] = useState<Access>("ok");
  const [platformsAccess, setPlatformsAccess] = useState<Access>("ok");
  const [postNotice, setPostNotice] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  // Role is read on the client only (cookie). Until it is known, and when it cannot be
  // determined at all, the controls stay visible — the backend is still the authority and
  // its refusal is shown. A known non-writer role gets a read-only screen.
  const [role, setRole] = useState("");
  useEffect(() => { setRole(readRole()); }, []);
  const canWrite = role === "" || WRITE_ROLES.includes(role);

  const fetchPosts = async () => {
    setPostsLoading(true);
    try {
      const data = await apiFetch("/api/social-media-posts", {}, { silent: true });
      setPosts(Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : []);
      setPostsAccess("ok");
    } catch (e) {
      // A refused or failed read is not "no posts yet" — say which it is.
      setPosts([]);
      setPostsAccess(errStatus(e) === 403 ? "denied" : "error");
    } finally {
      setPostsLoading(false);
    }
  };

  useEffect(() => { fetchPosts(); }, []);

  const togglePostPlatform = (p: string) => {
    setPostForm((f) => ({
      ...f,
      platforms: f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p],
    }));
  };

  // Sends an already-saved post through the real publish path. The backend marks it
  // "published" only when at least one platform accepted it; anything else comes back as an
  // error (422 = nothing connected, post left as it was; 502 = a platform refused it).
  const publishSaved = async (id: string, justCreated: boolean) => {
    try {
      const res = await apiFetch(`/api/social-media-posts/${id}/publish`, { method: "PUT" }, { silent: true });
      const st = String(res?.status || "").toLowerCase();
      const partial = typeof res?.publishError === "string" ? res.publishError.trim() : "";
      if (st === "published" && !partial) {
        setPostNotice({ kind: "ok", text: "Published." });
      } else if (st === "published") {
        setPostNotice({ kind: "warn", text: `Published to some channels only — ${partial}` });
      } else {
        setPostNotice({ kind: "warn", text: `Not published${st ? ` (status: ${st})` : ""}${partial ? ` — ${partial}` : ""}.` });
      }
    } catch (e) {
      const status = errStatus(e);
      const msg = errMessage(e, "Publishing failed.");
      if (status === 422) {
        setPostNotice({
          kind: "warn",
          // The backend's reason ends with the per-channel detail in parentheses.
          text: justCreated
            ? `Saved as draft — no platform is connected, so nothing was posted.${msg.includes("(") ? ` ${msg.slice(msg.indexOf("("))}` : ""}`
            : msg,
        });
      } else if (status === 403) {
        setPostNotice({ kind: "error", text: "You don't have permission to publish posts." });
      } else {
        setPostNotice({
          kind: "error",
          text: justCreated ? `The post was saved but NOT published: ${msg}` : `Not published: ${msg}`,
        });
      }
    }
  };

  const publishExisting = async (id: string) => {
    setPublishingId(id); setPostNotice(null);
    try {
      await publishSaved(id, false);
      await fetchPosts();
    } finally {
      setPublishingId(null);
    }
  };

  const createPost = async (intent: "draft" | "scheduled" | "publish") => {
    if (!postForm.content.trim()) { setPostError("Write some content first."); return; }
    if (intent === "scheduled" && !postForm.scheduledAt) { setPostError("Pick a date & time to schedule."); return; }
    if (intent !== "draft" && postForm.platforms.length === 0) { setPostError("Pick at least one channel."); return; }
    setSavingPost(true); setPostError(""); setPostNotice(null);
    try {
      // "Publish now" saves a draft first, then publishes it. The status is never sent as
      // "published": only the publish endpoint can set that, after a platform accepts the post.
      const created = await apiFetch("/api/social-media-posts", {
        method: "POST",
        body: JSON.stringify({
          title: postForm.title || null,
          content: postForm.content,
          contentType: postForm.contentType,
          platforms: postForm.platforms,
          hashtags: postForm.hashtags ? postForm.hashtags.split(/[\s,]+/).filter(Boolean) : [],
          mediaUrl: postForm.mediaUrl || null,
          linkUrl: postForm.linkUrl || null,
          scheduledAt: intent === "scheduled" ? postForm.scheduledAt : null,
          status: intent === "scheduled" ? "scheduled" : "draft",
        }),
      }, { silent: true });
      // The post now exists, so the form can close whatever happens to the publish step.
      setShowCompose(false);
      setPostForm(emptyPost);
      if (intent === "publish") {
        if (created?.id) {
          await publishSaved(String(created.id), true);
        } else {
          setPostNotice({ kind: "warn", text: "Saved as draft, but it could not be published (the server returned no post id). Use Publish on the post below." });
        }
      } else if (intent === "scheduled") {
        setPostNotice({ kind: "ok", text: "Scheduled. It will be marked published only if a connected channel accepts it." });
      } else {
        setPostNotice({ kind: "ok", text: "Draft saved." });
      }
      await fetchPosts();
    } catch (e) {
      setPostError(
        errStatus(e) === 403
          ? "You don't have permission to create posts."
          : errMessage(e, "Could not save this post.")
      );
    } finally {
      setSavingPost(false);
    }
  };

  // Followers/engagement start as "—" (no data): followers are filled from the
  // backend's real followerCount in fetchSettings; engagement has no backend
  // source yet, so it stays "—" rather than showing a fabricated percentage.
  const [platforms, setPlatforms] = useState<SocialPlatform[]>([
    { id: "facebook", name: "Facebook", icon: "📘", color: "#1877F2", url: "", enabled: true, followers: "—", engagement: "—" },
    { id: "instagram", name: "Instagram", icon: "📸", color: "#E4405F", url: "", enabled: true, followers: "—", engagement: "—" },
    { id: "tiktok", name: "TikTok", icon: "🎵", color: "#000000", url: "", enabled: true, followers: "—", engagement: "—" },
    { id: "youtube", name: "YouTube", icon: "▶️", color: "#FF0000", url: "", enabled: false, followers: "—", engagement: "—" },
    { id: "linkedin", name: "LinkedIn", icon: "💼", color: "#0A66C2", url: "", enabled: false, followers: "—", engagement: "—" },
    { id: "twitter", name: "X (Twitter)", icon: "🐦", color: "#1DA1F2", url: "", enabled: false, followers: "—", engagement: "—" },
    { id: "zalo", name: "Zalo", icon: "💬", color: "#0068FF", url: "", enabled: true, followers: "—", engagement: "—" },
  ]);

  const [pixels, setPixels] = useState<SocialPixel[]>([
    { id: "fb_pixel", platform: "Facebook Pixel", pixelId: "", enabled: false },
    { id: "ga4", platform: "Google Analytics 4", pixelId: "", enabled: false },
    { id: "gtm", platform: "Google Tag Manager", pixelId: "", enabled: false },
    { id: "tiktok_pixel", platform: "TikTok Pixel", pixelId: "", enabled: false },
    { id: "linkedin_insight", platform: "LinkedIn Insight Tag", pixelId: "", enabled: false },
  ]);

  const [sharingDefaults, setSharingDefaults] = useState({
    ogTitle: "LERA Education - English Learning Center",
    ogTitleVi: "LERA - Trung tâm Giáo dục Tiếng Anh",
    ogDescription: "Premier English education for all ages. Expert teachers, proven methods.",
    ogDescriptionVi: "Giáo dục tiếng Anh hàng đầu cho mọi lứa tuổi.",
    ogImage: "",
    twitterCard: "summary_large_image",
    twitterHandle: "",
  });

  useEffect(() => {
    fetchSettings();
  }, []);

  // liveOnly: refresh just the connection state after connect/sync/disconnect, without
  // re-reading the saved links (which would discard edits the user has not saved yet).
  const fetchSettings = async (opts: { liveOnly?: boolean } = {}) => {
    try {
      // Real backend platforms (UUIDs + live connection state).
      let live: any[] = [];
      let liveLoaded = false;
      try {
        const d = await apiFetch("/api/social-platforms", {}, { silent: true });
        live = Array.isArray(d) ? d : Array.isArray(d?.content) ? d.content : [];
        liveLoaded = true;
        setPlatformsAccess("ok");
      } catch (e) {
        setPlatformsAccess(errStatus(e) === 403 ? "denied" : "error");
      }

      // Saved links / toggles / pixels / sharing defaults (what "Save All Changes" writes).
      const cmsRaw = opts.liveOnly ? null : await apiFetch("/api/cms-settings/map/social").catch(() => null);
      const cms: Record<string, string> | null = cmsRaw && typeof cmsRaw === "object" ? cmsRaw : null;

      // ONE merge, from the current state — two separate setPlatforms(platforms.map(...))
      // calls used to both start from the initial list, so the second erased the first.
      setPlatforms((prev) => prev.map((p) => {
        let next: SocialPlatform = { ...p };
        const ap = live.find((x: any) =>
          String(x?.platformName || "").toLowerCase() === p.id.toLowerCase()
        );
        if (ap) {
          const fc = Number(ap.followerCount) || 0;
          const gr = ap.growthRate == null ? NaN : Number(ap.growthRate);
          next = {
            ...next,
            realId: ap.id as string,
            connected: !!ap.isConnected,
            pageId: (ap.pageId as string) || "",
            followerCount: fc,
            lastSyncAt: (ap.lastSyncAt as string) || "",
            followers: fc <= 0 ? "—" : fc >= 1000 ? `${(fc / 1000).toFixed(1)}K` : String(fc),
            growthRate: Number.isFinite(gr) ? gr : null,
          };
          if (!opts.liveOnly) {
            next.url = (ap.pageUrl as string) || next.url;
            if (typeof ap.isActive === "boolean") next.enabled = ap.isActive;
          }
        } else if (liveLoaded) {
          next = { ...next, realId: undefined, connected: false };
        }
        if (cms) {
          // The saved values win: this is where Save writes the link and the on/off toggle,
          // so this is what must be read back.
          const savedUrl = cms[`social_${p.id}_url`];
          if (typeof savedUrl === "string" && savedUrl) next.url = savedUrl;
          const savedEnabled = cms[`social_${p.id}_enabled`];
          if (savedEnabled === "true" || savedEnabled === "false") next.enabled = savedEnabled === "true";
        }
        return next;
      }));

      if (cms) {
        setPixels((prev) => prev.map((px) => ({
          ...px,
          pixelId: cms[`pixel_${px.id}`] || "",
          enabled: !!cms[`pixel_${px.id}`],
        })));

        setSharingDefaults((prev) => ({
          ogTitle: cms.og_title || prev.ogTitle,
          ogTitleVi: cms.og_title_vi || prev.ogTitleVi,
          ogDescription: cms.og_description || prev.ogDescription,
          ogDescriptionVi: cms.og_description_vi || prev.ogDescriptionVi,
          ogImage: cms.og_image || "",
          twitterCard: cms.twitter_card || "summary_large_image",
          twitterHandle: cms.twitter_handle || "",
        }));
      }
    } catch (error) {
      console.error("Error fetching social settings:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // Every setting must carry category "social" — the read endpoint (/map/social)
      // filters by category, so settings saved without it never come back (links
      // appeared not to persist).
      const settings: { key: string; value: string; category: string }[] = [];
      const cat = "social";

      // Platform settings
      platforms.forEach((p) => {
        settings.push({ key: `social_${p.id}_url`, value: p.url, category: cat });
        settings.push({ key: `social_${p.id}_enabled`, value: String(p.enabled), category: cat });
      });

      // Pixel settings
      pixels.forEach((px) => {
        settings.push({ key: `pixel_${px.id}`, value: px.pixelId, category: cat });
      });

      // Sharing defaults
      settings.push({ key: "og_title", value: sharingDefaults.ogTitle, category: cat });
      settings.push({ key: "og_title_vi", value: sharingDefaults.ogTitleVi, category: cat });
      settings.push({ key: "og_description", value: sharingDefaults.ogDescription, category: cat });
      settings.push({ key: "og_description_vi", value: sharingDefaults.ogDescriptionVi, category: cat });
      settings.push({ key: "og_image", value: sharingDefaults.ogImage, category: cat });
      settings.push({ key: "twitter_card", value: sharingDefaults.twitterCard, category: cat });
      settings.push({ key: "twitter_handle", value: sharingDefaults.twitterHandle, category: cat });

      await apiFetch("/api/cms-settings/batch", {
        method: "PUT",
        body: JSON.stringify({ settings }),
      });
      alert("Social media settings saved successfully!");
    } catch (error) {
      console.error("Error saving settings:", error);
      alert("Error saving settings. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const updatePlatform = (id: string, field: keyof SocialPlatform, value: string | boolean) => {
    setPlatforms((prev) => prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
  };

  const updatePixel = (id: string, field: keyof SocialPixel, value: string | boolean) => {
    setPixels((prev) => prev.map((px) => (px.id === id ? { ...px, [field]: value } : px)));
  };

  // Store the Page ID + access token on the backend so a sync can pull live data.
  const handleConnect = async (p: SocialPlatform) => {
    if (!connectForm) return;
    if (!p.realId) { alert(`${p.name} isn't registered in the backend yet.`); return; }
    if (!connectForm.pageId.trim() || !connectForm.token.trim()) {
      alert("Enter both the Page ID and the Page Access Token.");
      return;
    }
    try {
      await apiFetch(`/api/social-platforms/${p.realId}/connect`, {
        method: "PUT",
        body: JSON.stringify({ pageId: connectForm.pageId.trim(), accessToken: connectForm.token.trim() }),
      });
      setConnectForm(null);
      await fetchSettings({ liveOnly: true });
      alert(`${p.name} connected. Click “Sync now” to pull live data.`);
    } catch (e: any) {
      alert(e?.message || "Could not connect.");
    }
  };

  // Pull live metrics from the provider (Facebook/Instagram Graph API).
  const handleSync = async (p: SocialPlatform) => {
    if (!p.realId) return;
    setSyncing(p.id);
    try {
      await apiFetch(`/api/social-platforms/${p.realId}/sync`, { method: "PUT" });
      await fetchSettings({ liveOnly: true });
      alert(`${p.name} synced from the provider.`);
    } catch (e: any) {
      // Surfaces the backend's honest message, e.g. "Connect facebook first…".
      alert(e?.message || "Sync failed.");
    } finally {
      setSyncing(null);
    }
  };

  const handleDisconnect = async (p: SocialPlatform) => {
    if (!p.realId) return;
    try {
      await apiFetch(`/api/social-platforms/${p.realId}/disconnect`, { method: "PUT" });
      await fetchSettings({ liveOnly: true });
    } catch (e: any) {
      alert(e?.message || "Could not disconnect.");
    }
  };

  // Real follower change across the channels that have one recorded: each platform's
  // growthRate is the % change vs its previous sync, so the previous total is recoverable.
  // null (shown as "—") until at least one channel has been synced twice.
  const followerGrowth: number | null = (() => {
    if (platformsAccess !== "ok") return null;
    let now = 0;
    let before = 0;
    platforms.forEach((p) => {
      const g = p.growthRate;
      const fc = p.followerCount || 0;
      if (fc > 0 && typeof g === "number" && g !== 0 && g > -100) {
        now += fc;
        before += fc / (1 + g / 100);
      }
    });
    return before > 0 ? ((now - before) / before) * 100 : null;
  })();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Link href={backHref} className="text-gray-500 hover:text-gray-700">
                ← Back
              </Link>
              <div>
                <h1 className="text-xl font-bold text-gray-900">📱 Social Media Management</h1>
                <p className="text-sm text-gray-500">Manage social links, tracking pixels, and sharing defaults</p>
              </div>
            </div>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 flex items-center gap-2"
            >
              {isSaving ? "Saving..." : "💾 Save All Changes"}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-6 pt-6">
        <div className="flex gap-2 border-b border-gray-200">
          {[
            { id: "posts", label: "📝 Company Posts", desc: "Compose & schedule" },
            { id: "platforms", label: "🔗 Social Platforms", desc: "Links & profiles" },
            { id: "pixels", label: "📊 Tracking Pixels", desc: "Analytics & ads" },
            { id: "sharing", label: "🔄 Sharing Defaults", desc: "OG & meta tags" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-6 py-3 font-medium border-b-2 transition-colors ${
                activeTab === tab.id
                  ? "border-blue-600 text-blue-600"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto px-6 py-8">
        {/* Social Platforms Tab */}
        {activeTab === "platforms" && (
          <div className="space-y-4">
            {platformsAccess === "denied" && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                🔒 Your role does not have access to the live channel connections, so connection status and follower
                counts are not shown here. Ask the Chairman if you need this.
              </div>
            )}
            {platformsAccess === "error" && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                Could not load the live channel connections. Connection status and follower counts are not shown.
              </div>
            )}
            {platformsAccess === "ok" && !canWrite && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
                👁️ Read-only: your role can see which channels are connected but cannot connect, sync or disconnect them.
              </div>
            )}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
              <div className="p-4 border-b border-gray-100 bg-gray-50">
                <h2 className="font-bold text-gray-900">Social Media Profiles</h2>
                <p className="text-sm text-gray-500">Configure your organization's social media links</p>
              </div>
              <div className="divide-y divide-gray-100">
                {platforms.map((platform) => (
                  <div key={platform.id} className="p-4 flex items-center gap-4">
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl"
                      style={{ backgroundColor: `${platform.color}20` }}
                    >
                      {platform.icon}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <span className="font-bold text-gray-900">{platform.name}</span>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={platform.enabled}
                            onChange={(e) => updatePlatform(platform.id, "enabled", e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                        </label>
                        {platform.followers && (
                          <span className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded-full">
                            {platform.followers} followers
                          </span>
                        )}
                        {platform.engagement && (
                          <span className="text-xs bg-green-100 text-green-600 px-2 py-1 rounded-full">
                            {platform.engagement} engagement
                          </span>
                        )}
                      </div>
                      <input
                        type="url"
                        value={platform.url}
                        onChange={(e) => updatePlatform(platform.id, "url", e.target.value)}
                        placeholder={`https://${platform.id}.com/lera-education`}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        disabled={!platform.enabled}
                      />

                      {/* Live connection — Facebook/Instagram pull real follower data via the Graph API */}
                      <div className="mt-3 border-t border-gray-100 pt-3">
                        <div className="flex items-center flex-wrap gap-2">
                          {platformsAccess !== "ok" ? (
                            <span className="text-xs bg-amber-100 text-amber-800 px-2 py-1 rounded-full">Connection status unavailable</span>
                          ) : platform.connected ? (
                            <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full">
                              ● Connected{platform.lastSyncAt ? ` · synced ${new Date(platform.lastSyncAt).toLocaleDateString()}` : ""}
                            </span>
                          ) : (
                            <span className="text-xs bg-gray-100 text-gray-500 px-2 py-1 rounded-full">○ Not connected</span>
                          )}
                          {platformsAccess === "ok" && typeof platform.growthRate === "number" && platform.growthRate !== 0 && (
                            <span className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded-full">
                              {platform.growthRate > 0 ? "+" : ""}{platform.growthRate.toFixed(1)}% since previous sync
                            </span>
                          )}
                          {!canWrite || platformsAccess !== "ok" ? null : (platform.id === "facebook" || platform.id === "instagram") ? (
                            <>
                              <button
                                onClick={() => handleSync(platform)}
                                disabled={syncing === platform.id || !platform.realId}
                                className="text-xs px-3 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                {syncing === platform.id ? "Syncing…" : "Sync now"}
                              </button>
                              <button
                                onClick={() => setConnectForm(connectForm?.id === platform.id ? null : { id: platform.id, pageId: platform.pageId || "", token: "" })}
                                className="text-xs px-3 py-1 rounded-lg border border-gray-300 hover:bg-gray-50"
                              >
                                {platform.connected ? "Reconnect" : "Connect"}
                              </button>
                              {platform.connected && (
                                <button onClick={() => handleDisconnect(platform)} className="text-xs px-3 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50">
                                  Disconnect
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-gray-400">Live sync available for Facebook &amp; Instagram</span>
                          )}
                        </div>
                        {canWrite && connectForm?.id === platform.id && (
                          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              value={connectForm.pageId}
                              onChange={(e) => setConnectForm({ ...connectForm, pageId: e.target.value })}
                              placeholder="Page ID (e.g. 1029384756)"
                              className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                            />
                            <input
                              value={connectForm.token}
                              onChange={(e) => setConnectForm({ ...connectForm, token: e.target.value })}
                              placeholder="Page Access Token"
                              className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                            />
                            <div className="sm:col-span-2 flex items-center gap-2 flex-wrap">
                              <button onClick={() => handleConnect(platform)} className="text-xs px-3 py-1.5 rounded-lg bg-green-600 text-white hover:bg-green-700">
                                Save &amp; connect
                              </button>
                              <button onClick={() => setConnectForm(null)} className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50">
                                Cancel
                              </button>
                              <span className="text-xs text-gray-400">Token is stored on the server and used to pull live followers.</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    {platform.url && (
                      <a
                        href={platform.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition"
                      >
                        Visit ↗
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl p-4 text-white">
                <div className="text-3xl mb-1">📊</div>
                <div className="text-2xl font-bold">
                  {platformsAccess !== "ok" ? "—" : (() => { const t = platforms.reduce((s, p) => s + (p.followerCount || 0), 0); return t >= 1000 ? `${(t / 1000).toFixed(1)}K` : String(t); })()}
                </div>
                <div className="text-blue-100 text-sm">Total Followers</div>
              </div>
              <div className="bg-gradient-to-br from-green-500 to-green-600 rounded-xl p-4 text-white">
                <div className="text-3xl mb-1">🔗</div>
                <div className="text-2xl font-bold">{platformsAccess !== "ok" ? "—" : platforms.filter((p) => p.connected).length}</div>
                <div className="text-green-100 text-sm">Connected (live)</div>
              </div>
              <div className="bg-gradient-to-br from-purple-500 to-purple-600 rounded-xl p-4 text-white">
                <div className="text-3xl mb-1">🔗</div>
                <div className="text-2xl font-bold">{platforms.filter((p) => p.enabled).length}</div>
                <div className="text-purple-100 text-sm">Active Platforms</div>
              </div>
              <div className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-xl p-4 text-white">
                <div className="text-3xl mb-1">📈</div>
                <div className="text-2xl font-bold">
                  {followerGrowth === null ? "—" : `${followerGrowth > 0 ? "+" : ""}${followerGrowth.toFixed(1)}%`}
                </div>
                <div className="text-orange-100 text-sm">
                  {followerGrowth === null ? "Follower growth — not recorded yet" : "Followers vs previous sync"}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tracking Pixels Tab */}
        {activeTab === "pixels" && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
              <div className="p-4 border-b border-gray-100 bg-gray-50">
                <h2 className="font-bold text-gray-900">Tracking & Analytics Pixels</h2>
                <p className="text-sm text-gray-500">Configure tracking codes for analytics and advertising</p>
              </div>
              <div className="divide-y divide-gray-100">
                {pixels.map((pixel) => (
                  <div key={pixel.id} className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <span className="font-bold text-gray-900">{pixel.platform}</span>
                        {pixel.pixelId && (
                          <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full">
                            ✓ Configured
                          </span>
                        )}
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pixel.enabled}
                          onChange={(e) => updatePixel(pixel.id, "enabled", e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={pixel.pixelId}
                      onChange={(e) => updatePixel(pixel.id, "pixelId", e.target.value)}
                      placeholder={`Enter your ${pixel.platform} ID`}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      {pixel.id === "fb_pixel" && "Format: 1234567890123456"}
                      {pixel.id === "ga4" && "Format: G-XXXXXXXXXX"}
                      {pixel.id === "gtm" && "Format: GTM-XXXXXXX"}
                      {pixel.id === "tiktok_pixel" && "Format: CXXXXXXXXXXXXXXXXX"}
                      {pixel.id === "linkedin_insight" && "Format: 1234567"}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Pixel Status Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">📘</div>
                  <div>
                    <div className="font-bold text-gray-900">Facebook Ads</div>
                    <div className="text-xs text-gray-500">Track conversions & retarget</div>
                  </div>
                </div>
                <div className={`text-sm ${pixels.find((p) => p.id === "fb_pixel")?.pixelId ? "text-green-600" : "text-gray-400"}`}>
                  {pixels.find((p) => p.id === "fb_pixel")?.pixelId ? "✓ Tracking Active" : "○ Not configured"}
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-orange-100 rounded-lg flex items-center justify-center">📊</div>
                  <div>
                    <div className="font-bold text-gray-900">Google Analytics</div>
                    <div className="text-xs text-gray-500">Website analytics</div>
                  </div>
                </div>
                <div className={`text-sm ${pixels.find((p) => p.id === "ga4")?.pixelId ? "text-green-600" : "text-gray-400"}`}>
                  {pixels.find((p) => p.id === "ga4")?.pixelId ? "✓ Tracking Active" : "○ Not configured"}
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-black rounded-lg flex items-center justify-center text-white">🎵</div>
                  <div>
                    <div className="font-bold text-gray-900">TikTok Ads</div>
                    <div className="text-xs text-gray-500">Track TikTok campaigns</div>
                  </div>
                </div>
                <div className={`text-sm ${pixels.find((p) => p.id === "tiktok_pixel")?.pixelId ? "text-green-600" : "text-gray-400"}`}>
                  {pixels.find((p) => p.id === "tiktok_pixel")?.pixelId ? "✓ Tracking Active" : "○ Not configured"}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Sharing Defaults Tab */}
        {activeTab === "sharing" && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
              <h2 className="font-bold text-gray-900 mb-4">Open Graph (Facebook, LinkedIn)</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Default Title (English)</label>
                  <input
                    type="text"
                    value={sharingDefaults.ogTitle}
                    onChange={(e) => setSharingDefaults({ ...sharingDefaults, ogTitle: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Default Title (Vietnamese)</label>
                  <input
                    type="text"
                    value={sharingDefaults.ogTitleVi}
                    onChange={(e) => setSharingDefaults({ ...sharingDefaults, ogTitleVi: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Default Description (English)</label>
                  <textarea
                    value={sharingDefaults.ogDescription}
                    onChange={(e) => setSharingDefaults({ ...sharingDefaults, ogDescription: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Default Description (Vietnamese)</label>
                  <textarea
                    value={sharingDefaults.ogDescriptionVi}
                    onChange={(e) => setSharingDefaults({ ...sharingDefaults, ogDescriptionVi: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Default Share Image URL</label>
                <input
                  type="url"
                  value={sharingDefaults.ogImage}
                  onChange={(e) => setSharingDefaults({ ...sharingDefaults, ogImage: e.target.value })}
                  placeholder="https://example.com/og-image.jpg"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                />
                <p className="text-xs text-gray-400 mt-1">Recommended size: 1200x630 pixels</p>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
              <h2 className="font-bold text-gray-900 mb-4">Twitter Card</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Card Type</label>
                  <select
                    value={sharingDefaults.twitterCard}
                    onChange={(e) => setSharingDefaults({ ...sharingDefaults, twitterCard: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="summary">Summary</option>
                    <option value="summary_large_image">Summary with Large Image</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Twitter Handle</label>
                  <input
                    type="text"
                    value={sharingDefaults.twitterHandle}
                    onChange={(e) => setSharingDefaults({ ...sharingDefaults, twitterHandle: e.target.value })}
                    placeholder="@leraacademy"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Preview */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
              <h2 className="font-bold text-gray-900 mb-4">📱 Share Preview</h2>
              <div className="max-w-md border border-gray-300 rounded-lg overflow-hidden">
                {sharingDefaults.ogImage ? (
                  <img src={sharingDefaults.ogImage} alt="OG Preview" className="w-full h-40 object-cover bg-gray-100" />
                ) : (
                  <div className="w-full h-40 bg-gray-100 flex items-center justify-center text-gray-400">
                    No image set
                  </div>
                )}
                <div className="p-3">
                  <div className="text-xs text-gray-400 uppercase">leraacademy.edu.vn</div>
                  <div className="font-bold text-gray-900 mt-1">{sharingDefaults.ogTitle || "Page Title"}</div>
                  <div className="text-sm text-gray-600 mt-1 line-clamp-2">
                    {sharingDefaults.ogDescription || "Page description will appear here"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Company Posts Tab */}
        {activeTab === "posts" && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Company posts</h2>
                <p className="text-sm text-gray-500">Compose, schedule and track posts across your channels.</p>
              </div>
              {canWrite && postsAccess !== "denied" && (
                <button
                  onClick={() => { setPostError(""); setShowCompose((s) => !s); }}
                  className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700"
                >
                  {showCompose ? "Close" : "✏️ Compose a post"}
                </button>
              )}
            </div>

            {!canWrite && postsAccess === "ok" && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
                👁️ Read-only: you can see company posts, but your role doesn&apos;t have permission to create,
                schedule or publish them. Posting is limited to the Chairman, CEO, Director and Super Admin.
              </div>
            )}

            {postNotice && (
              <div
                role="status"
                className={`rounded-xl border p-4 text-sm flex items-start justify-between gap-3 ${
                  postNotice.kind === "ok" ? "border-green-200 bg-green-50 text-green-800" :
                  postNotice.kind === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" :
                  "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                <span>{postNotice.text}</span>
                <button onClick={() => setPostNotice(null)} className="text-xs underline flex-shrink-0">Dismiss</button>
              </div>
            )}

            {canWrite && showCompose && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Title (optional)</label>
                  <input
                    type="text" aria-label="Post title"
                    value={postForm.title}
                    onChange={(e) => setPostForm({ ...postForm, title: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    placeholder="Internal title / campaign name"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Content *</label>
                  <textarea
                    aria-label="Post content" rows={4}
                    value={postForm.content}
                    onChange={(e) => setPostForm({ ...postForm, content: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    placeholder="What do you want to say? 🎉"
                  />
                  <p className="text-xs text-gray-400 mt-1">{postForm.content.length} characters</p>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
                    <select
                      aria-label="Content type"
                      value={postForm.contentType}
                      onChange={(e) => setPostForm({ ...postForm, contentType: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg bg-white"
                    >
                      {["post", "story", "reel", "video", "article", "carousel"].map((t) => (
                        <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Schedule for (optional)</label>
                    <input
                      type="datetime-local" aria-label="Schedule date and time"
                      value={postForm.scheduledAt}
                      onChange={(e) => setPostForm({ ...postForm, scheduledAt: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Channels</label>
                  <div className="flex flex-wrap gap-2">
                    {PLATFORM_OPTIONS.map((p) => (
                      <button
                        key={p} type="button" onClick={() => togglePostPlatform(p)}
                        className={`px-3 py-1.5 text-sm rounded-full border transition-colors ${
                          postForm.platforms.includes(p)
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-white text-gray-600 border-gray-300 hover:border-gray-400"
                        }`}
                      >{p}</button>
                    ))}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Media URL (optional)</label>
                    <input
                      type="url" aria-label="Media URL"
                      value={postForm.mediaUrl}
                      onChange={(e) => setPostForm({ ...postForm, mediaUrl: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                      placeholder="https://…/image.jpg"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Link (optional)</label>
                    <input
                      type="url" aria-label="Link URL"
                      value={postForm.linkUrl}
                      onChange={(e) => setPostForm({ ...postForm, linkUrl: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                      placeholder="https://leraacademy.edu.vn/…"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Hashtags (optional)</label>
                  <input
                    type="text" aria-label="Hashtags"
                    value={postForm.hashtags}
                    onChange={(e) => setPostForm({ ...postForm, hashtags: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    placeholder="#LERA #EnglishForKids"
                  />
                </div>

                {postError && <p className="text-sm text-red-600">{postError}</p>}

                <div className="flex flex-wrap justify-end gap-3 pt-2">
                  <button onClick={() => createPost("draft")} disabled={savingPost} className="px-4 py-2 text-gray-700 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
                    Save draft
                  </button>
                  <button onClick={() => createPost("scheduled")} disabled={savingPost} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50">
                    Schedule
                  </button>
                  <button onClick={() => createPost("publish")} disabled={savingPost} className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-semibold hover:bg-green-700 disabled:opacity-50">
                    {savingPost ? "Working…" : "Publish now"}
                  </button>
                </div>
              </div>
            )}

            {/* Posts list */}
            {postsLoading ? (
              <div className="text-center py-10 text-gray-400">Loading posts…</div>
            ) : postsAccess === "denied" ? (
              <div className="text-center py-10 px-4 text-amber-900 border border-amber-200 bg-amber-50 rounded-2xl">
                <div className="text-3xl mb-2">🔒</div>
                <p className="font-semibold">Your role doesn&apos;t have access to company posts.</p>
                <p className="text-sm mt-1">
                  You can open this screen, but the posts service refused the request, so nothing can be shown
                  or posted from here. Ask the Chairman if you need this.
                </p>
              </div>
            ) : postsAccess === "error" ? (
              <div className="text-center py-10 px-4 text-red-800 border border-red-200 bg-red-50 rounded-2xl">
                <p className="font-semibold">Could not load posts.</p>
                <button onClick={() => fetchPosts()} className="text-sm underline mt-1">Try again</button>
              </div>
            ) : posts.length === 0 ? (
              <div className="text-center py-10 text-gray-500 border border-dashed border-gray-200 rounded-2xl">
                {canWrite
                  ? <>No posts yet — click <b>Compose a post</b> to create your first one.</>
                  : <>No posts yet.</>}
              </div>
            ) : (
              <div className="space-y-3">
                {posts.map((post) => {
                  const s = (post.status || "draft").toLowerCase();
                  const badge =
                    s === "published" ? "bg-green-100 text-green-800" :
                    s === "scheduled" ? "bg-blue-100 text-blue-800" :
                    s === "pending_approval" ? "bg-amber-100 text-amber-800" :
                    s === "failed" ? "bg-red-100 text-red-800" :
                    s === "publishing" ? "bg-amber-100 text-amber-800" :
                    "bg-gray-100 text-gray-700";
                  const reason = typeof post.publishError === "string" ? post.publishError.trim() : "";
                  const canPublish = canWrite && (s === "draft" || s === "failed" || s === "scheduled");
                  const when = post.publishedAt || post.scheduledAt || post.createdAt;
                  return (
                    <div key={post.id} className="bg-white border border-gray-200 rounded-xl p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          {post.title && <p className="font-semibold text-gray-900">{post.title}</p>}
                          <p className="text-sm text-gray-700 line-clamp-2">{post.content}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            {(post.platforms || []).map((pl) => (
                              <span key={pl} className="px-2 py-0.5 text-xs rounded-full bg-gray-100 text-gray-600">{pl}</span>
                            ))}
                            {post.contentType && <span className="px-2 py-0.5 text-xs rounded-full bg-purple-50 text-purple-600">{post.contentType}</span>}
                          </div>
                          {reason && (
                            <p className={`text-xs mt-2 ${s === "failed" ? "text-red-700" : "text-amber-700"}`}>
                              {s === "failed" ? "Not published — " : s === "published" ? "Not sent to every channel — " : "Last publish attempt — "}
                              {reason}
                            </p>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <span className={`px-2 py-1 text-xs rounded-full ${badge}`}>{s.replace("_", " ")}</span>
                          {when && <p className="text-xs text-gray-400 mt-1">{new Date(when).toLocaleString()}</p>}
                          {canPublish && (
                            <button
                              onClick={() => publishExisting(post.id)}
                              disabled={publishingId !== null}
                              className="mt-2 px-3 py-1 text-xs rounded-lg border border-green-300 text-green-700 hover:bg-green-50 disabled:opacity-50"
                            >
                              {publishingId === post.id ? "Publishing…" : s === "failed" ? "Retry publish" : "Publish now"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

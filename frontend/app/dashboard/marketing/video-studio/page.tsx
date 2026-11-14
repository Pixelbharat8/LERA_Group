"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch } from "../../../../lib/api";
import { usePermissions } from "../../../context/PermissionContext";

/**
 * AI Video Studio — internal marketing/manager tool to auto-generate short promo videos.
 * Calls the ai_gateway video endpoints (/api/ai/video/*). Rendering is gated on a provider
 * the Chairman configures in Super Admin → AI Gateway; until then this shows a clear notice.
 */

const ALLOWED = [
  "CHAIRMAN", "CEO", "DIRECTOR", "SUPER_ADMIN", "SUPERADMIN", "ADMIN",
  "CENTER_MANAGER", "CENTER_ADMIN", "ACADEMIC_MANAGER", "MARKETING", "STAFF",
];

// social_media_service only lets org-wide roles create/publish posts
// (SocialMediaSecurity.ORG_WIDE_ROLES). Everyone else gets a 403, so the publish
// action is not offered to them.
const CAN_PUBLISH = ["SUPER_ADMIN", "SUPERADMIN", "CHAIRMAN", "CEO", "DIRECTOR"];

export default function VideoStudioPage() {
  const { hasPermission } = usePermissions();
  const role = useMemo(() => {
    if (typeof window === "undefined") return "";
    try {
      const u = JSON.parse(localStorage.getItem("user") || "{}");
      return String(u.roleName || u.role?.name || u.role || "").toUpperCase();
    } catch {
      return "";
    }
  }, []);
  const allowed = ALLOWED.includes(role) || hasPermission("socialMedia") || hasPermission("communication");
  const canPublish = CAN_PUBLISH.includes(role);

  const [status, setStatus] = useState<{ configured: boolean; provider: string; costPerRender: number } | null>(null);
  const [prompt, setPrompt] = useState("");
  const [images, setImages] = useState<string[]>([""]);
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<string>("");
  const [requests, setRequests] = useState<any[]>([]);
  const [acting, setActing] = useState<string | null>(null);
  const [requestsError, setRequestsError] = useState("");
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  // Video URLs found in this session's approve responses (covers nested provider payloads).
  const [sessionUrls, setSessionUrls] = useState<Record<string, string>>({});
  // Publish-to-social
  const PLATFORMS = ["facebook", "instagram", "tiktok", "youtube", "zalo"];
  const [pubUrl, setPubUrl] = useState("");
  const [pubCaption, setPubCaption] = useState("");
  const [pubPlatforms, setPubPlatforms] = useState<Set<string>>(new Set(["facebook", "instagram", "tiktok", "youtube"]));
  const [publishing, setPublishing] = useState(false);
  const [pubResult, setPubResult] = useState("");
  const [connected, setConnected] = useState<Set<string>>(new Set());

  const togglePlatform = (p: string) =>
    setPubPlatforms((prev) => {
      const next = new Set(prev);
      next.has(p) ? next.delete(p) : next.add(p);
      return next;
    });

  const publishToSocial = async () => {
    if (!pubUrl.trim() || pubPlatforms.size === 0) return;
    setPublishing(true);
    setPubResult("");
    try {
      // 1) create the post (video), 2) publish it — fans out to each connected platform.
      const created: any = await apiFetch("/api/social-media-posts", {
        method: "POST",
        body: JSON.stringify({
          title: pubCaption.trim().slice(0, 80) || "LERA video",
          content: pubCaption.trim(),
          platforms: Array.from(pubPlatforms),
          mediaUrls: [pubUrl.trim()],
          contentType: "video",
          status: "draft",
        }),
      });
      const id = created?.id;
      if (!id) throw new Error("Could not create the post");
      // The endpoint returns the saved SocialMediaPost: status "published" when at least one
      // platform accepted it, with publishError holding the per-platform reasons for any that
      // did not. (A total failure is a 502 and lands in the catch below.)
      const res: any = await apiFetch(`/api/social-media-posts/${id}/publish`, { method: "PUT" });
      const postStatus = String(res?.status || "").toLowerCase();
      const publishError = typeof res?.publishError === "string" ? res.publishError.trim() : "";
      if (postStatus === "published" && !publishError) {
        setPubResult("✅ Published.");
      } else if (postStatus === "published") {
        setPubResult("⚠️ Published to some platforms only. " + publishError);
      } else {
        setPubResult("⚠️ Not published" + (postStatus ? ` (status: ${postStatus})` : "") + (publishError ? ". " + publishError : "."));
      }
    } catch (e: any) {
      // Surfaces e.g. "tiktok: skipped: not connected" — connect the platform, then retry.
      setPubResult("⚠️ " + (e?.message || "Publish failed — connect the platform first."));
    }
    setPublishing(false);
  };

  useEffect(() => {
    apiFetch("/api/ai/video/status")
      .then((s: any) => setStatus(s))
      .catch(() => setStatus({ configured: false, provider: "", costPerRender: 0 }));
    loadRequests();
    // Which platforms are actually connected (so the chips show what will really post).
    if (!canPublish) return;
    apiFetch("/api/social-platforms")
      .then((list: any) => setConnected(new Set(
        (Array.isArray(list) ? list : [])
          .filter((p: any) => p.isConnected)
          .map((p: any) => String(p.platformName || "").toLowerCase()))))
      .catch(() => {});
  }, [canPublish]);

  // All statuses, not just PENDING: approving moves a request to RENDERED (or APPROVED when
  // the render failed), and a PENDING-only list made the finished video — and the chance to
  // retry a failed render — disappear the moment it was approved.
  const loadRequests = () =>
    apiFetch("/api/ai/video/requests")
      .then((r: any) => { setRequests(Array.isArray(r) ? r : []); setRequestsError(""); })
      .catch((e: any) => { setRequests([]); setRequestsError(e?.message || "Could not load requests."); });

  const decide = async (id: string, action: "approve" | "reject") => {
    setActing(id + action);
    setActionErrors((prev) => { const next = { ...prev }; delete next[id]; return next; });
    try {
      const res: any = await apiFetch(`/api/ai/video/requests/${id}/${action}`, { method: "POST", body: JSON.stringify({}) });
      if (action === "approve") {
        // Stored resultUrl only covers top-level URL fields; the raw provider result may nest it.
        const url = res?.request?.resultUrl || findVideoUrl(res?.result);
        if (url) setSessionUrls((prev) => ({ ...prev, [id]: url }));
      }
    } catch (e: any) {
      setActionErrors((prev) => ({ ...prev, [id]: e?.message || `${action} failed` }));
    }
    setActing(null);
    loadRequests();
  };

  const pendingRequests = requests.filter((r) => r.status === "PENDING");
  // APPROVED = approved but the render call failed (VideoController) — can be retried.
  const failedRequests = requests.filter((r) => r.status === "APPROVED");
  const renderedRequests = requests.filter((r) => r.status === "RENDERED");

  const fillPublishFrom = (r: any, url: string) => {
    setPubUrl(url);
    if (!pubCaption.trim() && r.prompt) setPubCaption(String(r.prompt));
  };

  const setImage = (i: number, v: string) => setImages((p) => p.map((x, idx) => (idx === i ? v : x)));
  const addImage = () => setImages((p) => [...p, ""]);
  const removeImage = (i: number) => setImages((p) => p.filter((_, idx) => idx !== i));

  /** Pull a video/result URL out of an arbitrary provider response (any depth). */
  const findVideoUrl = (obj: any): string => {
    const KEYS = ["url", "videoUrl", "video_url", "output", "outputUrl", "downloadUrl", "resultUrl", "mp4", "src"];
    const walk = (o: any): string => {
      if (!o || typeof o !== "object") return "";
      for (const k of KEYS) {
        const v = o[k];
        if (typeof v === "string" && /^https?:\/\//i.test(v)) return v;
      }
      for (const v of Object.values(o)) {
        if (v && typeof v === "object") {
          const found = walk(v);
          if (found) return found;
        }
      }
      return "";
    };
    return walk(obj);
  };

  const generate = async () => {
    setGenerating(true);
    setResult("");
    try {
      const res: any = await apiFetch("/api/ai/video/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: prompt.trim(),
          images: images.map((s) => s.trim()).filter(Boolean),
          aspectRatio,
        }),
      });
      setResult(JSON.stringify(res, null, 2));
      // Auto-fill the "Publish to social" URL from the render, so you don't paste it.
      const url = findVideoUrl(res);
      if (url && canPublish) {
        setPubUrl(url);
        if (!pubCaption.trim()) setPubCaption(prompt.trim());
      }
    } catch (e: any) {
      setResult("⚠️ " + (e?.message || "Generation failed"));
    }
    setGenerating(false);
  };

  if (!allowed) {
    return (
      <div className="max-w-2xl mx-auto p-8 text-center">
        <div className="text-5xl mb-4">🔒</div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Marketing access only</h1>
        <p className="text-gray-600">Ask the Chairman to grant you the Social Media / Communication feature.</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto p-6">
      <h1 className="text-2xl font-bold text-gray-900">🎬 AI Video Studio</h1>
      <p className="text-gray-500 mt-1 mb-6">Auto-generate short promo videos for social posts from photos + a prompt.</p>

      {status && !status.configured && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">
          <b>No video provider connected yet.</b> Auto video generation needs an external AI video service + API key
          (there&apos;s no free local renderer). A Chairman/Super Admin can add one in{" "}
          <Link href="/dashboard/superadmin/ai-gateway" className="underline font-medium">Super Admin → AI Gateway</Link>.
          You can still fill in the brief below.
        </div>
      )}
      {status?.configured && (
        <div className="mb-6 p-3 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800">
          ● Connected via <b>{status.provider || "provider"}</b>
          {status.costPerRender > 0 ? ` · ~$${status.costPerRender} per render` : ""}
        </div>
      )}

      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Prompt / script</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="e.g. 30-second promo: happy students in class, upbeat, ‘Book a free trial at LERA Academy’"
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Source images (URLs)</label>
          {images.map((img, i) => (
            <div key={i} className="flex gap-2 mb-2">
              <input
                value={img}
                onChange={(e) => setImage(i, e.target.value)}
                placeholder="https://… or /images/…"
                className="flex-1 border rounded-lg px-3 py-2 text-sm"
              />
              <button onClick={() => removeImage(i)} disabled={images.length === 1}
                className="w-9 rounded border border-red-200 text-red-500 hover:bg-red-50 disabled:opacity-30">✕</button>
            </div>
          ))}
          <button onClick={addImage} className="text-sm text-blue-600 hover:underline">＋ Add image</button>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Aspect ratio</label>
          <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm">
            <option value="9:16">9:16 — Reels / TikTok / Stories</option>
            <option value="1:1">1:1 — Feed square</option>
            <option value="16:9">16:9 — YouTube / landscape</option>
          </select>
        </div>

        <button
          onClick={generate}
          disabled={generating || !prompt.trim()}
          className="px-5 py-2.5 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50"
        >
          {generating ? "Generating…" : status?.configured ? `Generate video${status.costPerRender > 0 ? ` (~$${status.costPerRender})` : ""}` : "Generate (needs provider)"}
        </button>
      </div>

      {result && (
        <pre className="mt-6 p-4 rounded-lg bg-gray-900 text-gray-100 text-xs overflow-auto whitespace-pre-wrap">{result}</pre>
      )}

      {/* Publish a video straight to all connected social platforms (org-wide roles only) */}
      {!canPublish && (
        <div className="mt-10 rounded-xl border border-gray-200 p-5 text-sm text-gray-500">
          <b className="text-gray-700">Publishing to social</b> is limited to the Chairman, CEO, Director and Super Admin.
          Share the rendered video link with one of them to post it.
        </div>
      )}
      {canPublish && (
      <div className="mt-10 rounded-xl border border-gray-200 p-5">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">📢 Publish to social</h2>
        <p className="text-sm text-gray-500 mb-4">
          Post a video to your platforms in one go. Paste the video URL (from a render above or anywhere),
          pick platforms, and publish — it fans out to each <b>connected</b> network (others are skipped).
        </p>
        <div className="space-y-3">
          <input
            value={pubUrl}
            onChange={(e) => setPubUrl(e.target.value)}
            placeholder="Video URL (https://…)"
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
          <textarea
            value={pubCaption}
            onChange={(e) => setPubCaption(e.target.value)}
            rows={2}
            placeholder="Caption (shown on the post)"
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            {PLATFORMS.map((p) => {
              const isConn = connected.has(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePlatform(p)}
                  title={isConn ? "Connected — will post" : "Not connected — will be skipped (connect it in Social Media)"}
                  className={`px-3 py-1.5 text-xs rounded-full border capitalize inline-flex items-center gap-1.5 ${
                    pubPlatforms.has(p) ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${isConn ? "bg-green-400" : "bg-gray-300"}`} />
                  {p}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-gray-400">🟢 = connected (will post) · ⚪ = not connected (skipped). Connect platforms in Marketing → Social Media.</p>
          <button
            onClick={publishToSocial}
            disabled={publishing || !pubUrl.trim() || pubPlatforms.size === 0}
            className="px-5 py-2.5 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:opacity-50"
          >
            {publishing ? "Publishing…" : `Publish to ${pubPlatforms.size} platform${pubPlatforms.size === 1 ? "" : "s"}`}
          </button>
          {pubResult && (
            <pre className="mt-2 p-3 rounded-lg bg-gray-900 text-gray-100 text-xs overflow-auto whitespace-pre-wrap">{pubResult}</pre>
          )}
        </div>
      </div>
      )}

      {/* Pending requests from students/customers — approving here is what triggers the paid render. */}
      <div className="mt-10">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">📥 Requests from students & customers</h2>
        <p className="text-sm text-gray-500 mb-4">They can only request — a render (and its cost) happens only when you approve.</p>
        {requestsError && (
          <div className="mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{requestsError}</div>
        )}
        {pendingRequests.length === 0 ? (
          <div className="py-8 text-center text-gray-400 border-2 border-dashed border-gray-200 rounded-xl">No pending requests.</div>
        ) : (
          <div className="space-y-3">
            {pendingRequests.map((r) => (
              <div key={r.id} className="p-4 border border-gray-200 rounded-xl bg-white">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-900 font-medium break-words">{r.prompt}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      {r.requesterLabel || "Someone"} · {r.aspectRatio || "9:16"}
                      {r.images ? ` · ${r.images.split("\n").filter(Boolean).length} image(s)` : ""}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => decide(r.id, "approve")} disabled={acting === r.id + "approve"}
                      className="px-3 py-1.5 text-xs rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                      {acting === r.id + "approve" ? "Rendering…" : status?.configured ? "Approve & render" : "Approve"}
                    </button>
                    <button onClick={() => decide(r.id, "reject")} disabled={acting === r.id + "reject"}
                      className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">Reject</button>
                  </div>
                </div>
                {actionErrors[r.id] && <p className="mt-2 text-xs text-red-600 break-words">⚠️ {actionErrors[r.id]}</p>}
              </div>
            ))}
          </div>
        )}

        {failedRequests.length > 0 && (
          <div className="mt-8">
            <h3 className="text-sm font-semibold text-gray-900 mb-1">⚠️ Approved — render failed</h3>
            <p className="text-xs text-gray-500 mb-3">These were approved but the provider call did not succeed. No video exists yet; retry the render or reject.</p>
            <div className="space-y-3">
              {failedRequests.map((r) => (
                <div key={r.id} className="p-4 border border-amber-200 rounded-xl bg-amber-50">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900 font-medium break-words">{r.prompt}</p>
                      <p className="text-xs text-gray-500 mt-1">{r.requesterLabel || "Someone"} · {r.aspectRatio || "9:16"}</p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button onClick={() => decide(r.id, "approve")} disabled={acting === r.id + "approve"}
                        className="px-3 py-1.5 text-xs rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                        {acting === r.id + "approve" ? "Rendering…" : "Retry render"}
                      </button>
                      <button onClick={() => decide(r.id, "reject")} disabled={acting === r.id + "reject"}
                        className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50">Reject</button>
                    </div>
                  </div>
                  {actionErrors[r.id] && <p className="mt-2 text-xs text-red-600 break-words">⚠️ {actionErrors[r.id]}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {renderedRequests.length > 0 && (
          <div className="mt-8">
            <h3 className="text-sm font-semibold text-gray-900 mb-3">✅ Rendered</h3>
            <div className="space-y-3">
              {renderedRequests.map((r) => {
                const url: string = r.resultUrl || sessionUrls[r.id] || "";
                return (
                  <div key={r.id} className="p-4 border border-green-200 rounded-xl bg-white">
                    <p className="text-sm text-gray-900 font-medium break-words">{r.prompt}</p>
                    <p className="text-xs text-gray-400 mt-1">{r.requesterLabel || "Someone"} · {r.aspectRatio || "9:16"}</p>
                    {url ? (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <a href={url} target="_blank" rel="noopener noreferrer"
                          className="text-sm text-blue-600 hover:underline break-all">▶ Open video</a>
                        {canPublish && (
                          <button onClick={() => fillPublishFrom(r, url)}
                            className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 hover:bg-gray-50">
                            Use in “Publish to social”
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-amber-700">
                        The render was accepted, but the provider response contained no video link that could be saved.
                        Check the provider&apos;s dashboard for the output.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

package com.lera.social_media_service.service;

import com.lera.social_media_service.entity.SocialMediaPost;
import com.lera.social_media_service.entity.SocialPlatform;
import com.lera.social_media_service.repository.SocialPlatformRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.Map;

@Service
@RequiredArgsConstructor
@Slf4j
public class SocialMediaPublisher {
    
    private final SocialPlatformRepository socialPlatformRepository;
    private final FacebookApiClient facebookApiClient;
    private final InstagramApiClient instagramApiClient;
    private final TikTokApiClient tikTokApiClient;
    private final YouTubeApiClient youTubeApiClient;
    
    /** Scheduler entry point — only auto-posts platforms that opted in. Same result map as below. */
    public Map<String, String> publishPost(SocialMediaPost post) {
        return publishPost(post, false);
    }

    /**
     * True only when at least one platform actually accepted the post. A "skipped: ..."
     * (not connected, auto-post off, not implemented) or "error: ..." entry is NOT a publish —
     * callers must not mark a post published unless this returns true.
     */
    public static boolean anyPosted(Map<String, String> results) {
        return results != null && results.values().stream().anyMatch(v -> v != null && v.startsWith("posted"));
    }

    /** True when every targeted platform accepted the post. */
    public static boolean allPosted(Map<String, String> results) {
        return results != null && !results.isEmpty()
                && results.values().stream().allMatch(v -> v != null && v.startsWith("posted"));
    }

    /** True when at least one platform was attempted and failed (as opposed to merely skipped). */
    public static boolean anyError(Map<String, String> results) {
        return results != null && results.values().stream().anyMatch(v -> v != null && v.startsWith("error"));
    }

    /** One-line per-platform summary, bounded to fit publish_error VARCHAR(255). */
    public static String summarize(Map<String, String> results) {
        if (results == null || results.isEmpty()) return "no platforms specified";
        String s = results.entrySet().stream()
                .map(e -> "_".equals(e.getKey()) ? e.getValue() : e.getKey() + ": " + e.getValue())
                .collect(java.util.stream.Collectors.joining("; "));
        return s.length() > 250 ? s.substring(0, 250) : s;
    }

    /**
     * Publish a post to all its platforms. Returns a per-platform result map
     * (e.g. {"facebook": "posted: 123_456", "instagram": "skipped: not connected"}).
     * When {@code force} is true (a manual "Publish now"), the per-platform auto-post
     * toggle is ignored — the user explicitly asked to publish.
     */
    public Map<String, String> publishPost(SocialMediaPost post, boolean force) {
        Map<String, String> results = new java.util.LinkedHashMap<>();
        String[] platforms = post.getPlatforms();
        if (platforms == null || platforms.length == 0) {
            results.put("_", "no platforms specified");
            return results;
        }
        for (String platformName : platforms) {
            String key = platformName.toLowerCase();
            try {
                results.put(key, publishToPlatform(post, key, force));
            } catch (Exception e) {
                log.error("Failed to publish to {}: {}", platformName, e.getMessage());
                results.put(key, "error: " + e.getMessage());
            }
        }
        return results;
    }

    private String publishToPlatform(SocialMediaPost post, String platformName, boolean force) {
        SocialPlatform platform = socialPlatformRepository.findByPlatformName(platformName).orElse(null);
        if (platform == null) return "skipped: platform not registered";
        if (!Boolean.TRUE.equals(platform.getIsConnected())) return "skipped: not connected";
        if (!force && !Boolean.TRUE.equals(platform.getAutoPost())) return "skipped: auto-post off";
        String accessToken = platform.getAccessToken();
        if (accessToken == null || accessToken.isEmpty()) return "skipped: no access token";

        Map<String, Object> result;
        switch (platformName) {
            case "facebook":
                result = facebookApiClient.publishPost(post, platform);
                if (result != null && result.get("id") != null) {
                    post.setFacebookPostId((String) result.get("id"));
                    return "posted: " + result.get("id");
                }
                return "error: no post id returned";

            case "instagram":
                result = instagramApiClient.publishPost(post, platform);
                if (result != null && result.get("id") != null) {
                    post.setInstagramPostId((String) result.get("id"));
                    return "posted: " + result.get("id");
                }
                return "error: no post id returned";

            case "tiktok":
                result = tikTokApiClient.publishPost(post, platform);
                if (result != null && result.get("id") != null) {
                    post.setTiktokPostId((String) result.get("id"));
                    return "posted: " + result.get("id");
                }
                return "error: no post id returned";

            case "youtube":
                result = youTubeApiClient.publishVideo(post, platform);
                if (result != null && result.get("id") != null) {
                    post.setYoutubeVideoId((String) result.get("id"));
                    return "posted: " + result.get("id");
                }
                return "error: no video id returned";

            case "zalo":
                return "skipped: Zalo publishing not implemented";

            default:
                return "skipped: " + platformName + " publishing not implemented";
        }
    }
}

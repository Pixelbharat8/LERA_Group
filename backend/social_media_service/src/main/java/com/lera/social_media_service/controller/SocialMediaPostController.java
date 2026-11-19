package com.lera.social_media_service.controller;

import com.lera.social_media_service.entity.SocialMediaPost;
import com.lera.social_media_service.repository.SocialMediaPostRepository;
import com.lera.social_media_service.security.AuthUser;
import com.lera.social_media_service.security.SocialMediaSecurity;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import jakarta.validation.Valid;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Pageable;

@RestController
@RequestMapping("/api/social-media-posts")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','STAFF')")
public class SocialMediaPostController {

    private final SocialMediaPostRepository socialMediaPostRepository;
    private final com.lera.social_media_service.service.SocialMediaPublisher socialMediaPublisher;

    @GetMapping
    public ResponseEntity<List<SocialMediaPost>> getAllPosts(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String platform,
            @RequestParam(required = false) Integer limit) {

        List<SocialMediaPost> posts = status != null
                ? socialMediaPostRepository.findByStatus(status.toLowerCase())
                : socialMediaPostRepository.findAllOrderByCreatedAtDesc();

        if (platform != null && !platform.isEmpty()) {
            final String platformLower = platform.toLowerCase();
            posts = posts.stream()
                    .filter(p -> p.getPlatforms() != null
                            && Arrays.stream(p.getPlatforms())
                            .anyMatch(plat -> plat.toLowerCase().contains(platformLower)))
                    .toList();
        }

        if (limit != null && limit > 0 && posts.size() > limit) {
            posts = posts.subList(0, limit);
        }

        return ResponseEntity.ok(posts);
    }

    @GetMapping("/stats")
    public ResponseEntity<Map<String, Object>> getPostStats(Pageable pageable) {
        List<SocialMediaPost> allPosts = socialMediaPostRepository.findAll(pageable).getContent();

        int totalReach = allPosts.stream().mapToInt(p -> p.getReach() != null ? p.getReach() : 0).sum();
        int totalLikes = allPosts.stream().mapToInt(p -> p.getLikes() != null ? p.getLikes() : 0).sum();
        int totalShares = allPosts.stream().mapToInt(p -> p.getShares() != null ? p.getShares() : 0).sum();
        int totalComments = allPosts.stream().mapToInt(p -> p.getComments() != null ? p.getComments() : 0).sum();
        double engagementRate = totalReach > 0
                ? ((double) (totalLikes + totalComments + totalShares) / totalReach) * 100 : 0;

        Map<String, Object> stats = new HashMap<>();
        stats.put("totalPosts", allPosts.size());
        stats.put("scheduled", allPosts.stream().filter(p -> "scheduled".equals(p.getStatus())).count());
        stats.put("published", allPosts.stream().filter(p -> "published".equals(p.getStatus())).count());
        stats.put("drafts", allPosts.stream().filter(p -> "draft".equals(p.getStatus())).count());
        stats.put("pendingApproval", allPosts.stream().filter(p -> "pending_approval".equals(p.getStatus())).count());
        stats.put("totalReach", totalReach);
        stats.put("totalImpressions", allPosts.stream().mapToInt(p -> p.getImpressions() != null ? p.getImpressions() : 0).sum());
        stats.put("totalLikes", totalLikes);
        stats.put("totalShares", totalShares);
        stats.put("totalComments", totalComments);
        stats.put("totalClicks", allPosts.stream().mapToInt(p -> p.getClicks() != null ? p.getClicks() : 0).sum());
        stats.put("engagementRate", Math.round(engagementRate * 100.0) / 100.0);
        return ResponseEntity.ok(stats);
    }

    @GetMapping("/{id}")
    public ResponseEntity<SocialMediaPost> getPostById(@PathVariable UUID id) {
        return socialMediaPostRepository.findById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/status/{status}")
    public ResponseEntity<List<SocialMediaPost>> getPostsByStatus(@PathVariable String status) {
        return ResponseEntity.ok(socialMediaPostRepository.findByStatus(status));
    }

    @GetMapping("/scheduled")
    public ResponseEntity<List<SocialMediaPost>> getScheduledPosts() {
        return ResponseEntity.ok(socialMediaPostRepository.findByStatusOrderByScheduledAtDesc("scheduled"));
    }

    @GetMapping("/published")
    public ResponseEntity<List<SocialMediaPost>> getPublishedPosts() {
        return ResponseEntity.ok(socialMediaPostRepository.findByStatusOrderByScheduledAtDesc("published"));
    }

    @GetMapping("/campaign/{campaignId}")
    public ResponseEntity<List<SocialMediaPost>> getPostsByCampaign(@PathVariable UUID campaignId) {
        return ResponseEntity.ok(socialMediaPostRepository.findByCampaignId(campaignId));
    }

    @GetMapping("/calendar")
    public ResponseEntity<List<SocialMediaPost>> getPostsForCalendar(
            @RequestParam String start,
            @RequestParam String end) {
        LocalDateTime startDate = LocalDateTime.parse(start);
        LocalDateTime endDate = LocalDateTime.parse(end);
        return ResponseEntity.ok(socialMediaPostRepository.findByScheduledAtBetween(startDate, endDate));
    }

    /** Statuses a client may set directly. publishing / published / failed are owned by the
     *  publish path (PUT /{id}/publish and the scheduler) and reflect what a platform did. */
    private static final java.util.Set<String> CLIENT_STATUSES =
            java.util.Set.of("draft", "scheduled", "pending_approval");

    /** Normalises a client-supplied status, rejecting the publish-owned ones. */
    private static String clientStatus(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String s = raw.trim().toLowerCase();
        if (!CLIENT_STATUSES.contains(s)) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST,
                    "A post cannot be saved as \"" + s + "\". Save it as a draft or schedule it, "
                            + "then use Publish — it is marked published only when a platform accepts it.");
        }
        return s;
    }

    @PostMapping
    public ResponseEntity<SocialMediaPost> createPost(
            @Valid @RequestBody SocialMediaPost post,
            @AuthenticationPrincipal AuthUser authUser) {
        SocialMediaSecurity.assertOrgWideMutate(authUser);
        UUID self = SocialMediaSecurity.requireUserId(authUser);
        String status = clientStatus(post.getStatus());
        if ("scheduled".equals(status) && post.getScheduledAt() == null) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST,
                    "Pick a date and time to schedule this post.");
        }
        // A create is always a new row authored by the caller; nothing about its publish
        // outcome can be supplied by the client.
        post.setId(null);
        post.setCreatedBy(self);
        post.setStatus(status == null ? "draft" : status);
        post.setPublishedAt(null);
        post.setPublishError(null);
        post.setFacebookPostId(null);
        post.setInstagramPostId(null);
        post.setTiktokPostId(null);
        post.setYoutubeVideoId(null);
        post.setApprovedBy(null);
        post.setApprovedAt(null);
        post.setCreatedAt(LocalDateTime.now());
        post.setUpdatedAt(LocalDateTime.now());
        return ResponseEntity.ok(socialMediaPostRepository.save(post));
    }

    @PutMapping("/{id}")
    public ResponseEntity<SocialMediaPost> updatePost(
            @PathVariable UUID id,
            @Valid @RequestBody SocialMediaPost details,
            @AuthenticationPrincipal AuthUser authUser) {
        SocialMediaSecurity.assertOrgWideMutate(authUser);
        return socialMediaPostRepository.findById(id).map(post -> {
            if (details.getTitle() != null) post.setTitle(details.getTitle());
            if (details.getContent() != null) post.setContent(details.getContent());
            if (details.getContentType() != null) post.setContentType(details.getContentType());
            if (details.getMediaUrls() != null) post.setMediaUrls(details.getMediaUrls());
            if (details.getPlatforms() != null) post.setPlatforms(details.getPlatforms());
            if (details.getHashtags() != null) post.setHashtags(details.getHashtags());
            if (details.getLinkUrl() != null) post.setLinkUrl(details.getLinkUrl());
            if (details.getScheduledAt() != null) post.setScheduledAt(details.getScheduledAt());
            // Editing a post re-sends its current status; only an actual change is validated,
            // and a change may never move a post into a publish-owned status.
            if (details.getStatus() != null && !details.getStatus().isBlank()
                    && !details.getStatus().trim().equalsIgnoreCase(post.getStatus())) {
                String current = post.getStatus() == null ? "" : post.getStatus().toLowerCase();
                if ("published".equals(current) || "publishing".equals(current)) {
                    // Re-scheduling a live post would have the scheduler send it out again.
                    throw new org.springframework.web.server.ResponseStatusException(
                            org.springframework.http.HttpStatus.BAD_REQUEST,
                            "This post has already been published; its status cannot be changed");
                }
                String next = clientStatus(details.getStatus());
                if ("scheduled".equals(next) && post.getScheduledAt() == null) {
                    throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,
                            "Choose a date and time before scheduling this post");
                }
                post.setStatus(next);
            }
            if (details.getCampaignId() != null) post.setCampaignId(details.getCampaignId());
            post.setUpdatedAt(LocalDateTime.now());
            return ResponseEntity.ok(socialMediaPostRepository.save(post));
        }).orElse(ResponseEntity.notFound().build());
    }

    @PutMapping("/{id}/schedule")
    public ResponseEntity<SocialMediaPost> schedulePost(
            @PathVariable UUID id,
            @Valid @RequestBody Map<String, String> body,
            @AuthenticationPrincipal AuthUser authUser) {
        SocialMediaSecurity.assertOrgWideMutate(authUser);
        return socialMediaPostRepository.findById(id).map(post -> {
            if (body.get("scheduledAt") != null) {
                post.setScheduledAt(LocalDateTime.parse(body.get("scheduledAt")));
            }
            if (post.getScheduledAt() == null) {
                // The scheduler only picks up posts with a time; without one it would sit forever.
                throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,
                        "Choose a date and time before scheduling this post");
            }
            post.setStatus("scheduled");
            post.setUpdatedAt(LocalDateTime.now());
            return ResponseEntity.ok(socialMediaPostRepository.save(post));
        }).orElse(ResponseEntity.notFound().build());
    }

    @PutMapping("/{id}/publish")
    public ResponseEntity<SocialMediaPost> publishPost(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        SocialMediaSecurity.assertOrgWideMutate(authUser);
        return socialMediaPostRepository.findById(id).map(post -> {
            // Atomically claim so a double-click, or a race with the scheduler,
            // can't publish the same post twice. 0 => it's already publishing or
            // published.
            if (socialMediaPostRepository.claimForManualPublish(id) == 0) {
                throw new org.springframework.web.server.ResponseStatusException(
                        org.springframework.http.HttpStatus.CONFLICT,
                        "Post is already publishing or published");
            }
            // The entity was loaded before the claim flipped the row to "publishing", so it
            // still holds the status the post had when the user pressed Publish.
            String previousStatus = post.getStatus() == null ? "draft" : post.getStatus();

            // Actually publish to the connected networks (Graph API etc.). force=true so an
            // explicit "Publish now" ignores the per-platform auto-post toggle.
            Map<String, String> results;
            try {
                results = socialMediaPublisher.publishPost(post, true);
            } catch (RuntimeException e) {
                // Never leave the row stuck in "publishing".
                post.setStatus("failed");
                post.setPublishError(truncate(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
                post.setUpdatedAt(LocalDateTime.now());
                socialMediaPostRepository.save(post);
                throw e;
            }
            boolean anyPosted = com.lera.social_media_service.service.SocialMediaPublisher.anyPosted(results);
            boolean allPosted = com.lera.social_media_service.service.SocialMediaPublisher.allPosted(results);
            boolean anyError = com.lera.social_media_service.service.SocialMediaPublisher.anyError(results);
            String summary = com.lera.social_media_service.service.SocialMediaPublisher.summarize(results);

            post.setUpdatedAt(LocalDateTime.now());
            log.info("Publish post {} -> {}", id, results);
            if (anyPosted) {
                post.setStatus("published");
                post.setPublishedAt(LocalDateTime.now());
                // Partial success keeps the reasons for the platforms that did not take it.
                post.setPublishError(allPosted ? null : summary);
                return ResponseEntity.ok(socialMediaPostRepository.save(post));
            }
            if (!anyError) {
                // Nothing was even attempted (no platform connected / none selected). That is not
                // a failed send: put the post back where it was and say so plainly.
                String restored = "failed".equals(previousStatus) || "publishing".equals(previousStatus)
                        ? "draft" : previousStatus;
                post.setStatus(restored);
                post.setPublishError(summary);
                socialMediaPostRepository.save(post);
                throw new org.springframework.web.server.ResponseStatusException(
                        org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY,
                        "Not published — no selected platform is connected. The post is kept as "
                                + ("draft".equals(restored) ? "a draft" : restored.replace('_', ' '))
                                + ". (" + summary + ")");
            }
            // A platform was tried and refused — persist the failure, then surface the reason.
            post.setStatus("failed");
            post.setPublishError(summary);
            socialMediaPostRepository.save(post);
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_GATEWAY, summary);
        }).orElseThrow(() -> new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.NOT_FOUND, "Post not found"));
    }

    private static String truncate(String s) {
        // publish_error is VARCHAR(255) — keep it within bounds.
        return s.length() > 250 ? s.substring(0, 250) : s;
    }

    @PutMapping("/{id}/approve")
    public ResponseEntity<SocialMediaPost> approvePost(
            @PathVariable UUID id,
            @Valid @RequestBody Map<String, String> body,
            @AuthenticationPrincipal AuthUser authUser) {
        SocialMediaSecurity.assertOrgWideMutate(authUser);
        return socialMediaPostRepository.findById(id).map(post -> {
            if (body.get("approvedBy") != null) {
                post.setApprovedBy(UUID.fromString(body.get("approvedBy")));
            } else {
                post.setApprovedBy(SocialMediaSecurity.requireUserId(authUser));
            }
            post.setApprovedAt(LocalDateTime.now());
            post.setStatus("scheduled");
            post.setUpdatedAt(LocalDateTime.now());
            return ResponseEntity.ok(socialMediaPostRepository.save(post));
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deletePost(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        SocialMediaSecurity.assertOrgWideMutate(authUser);
        if (socialMediaPostRepository.existsById(id)) {
            socialMediaPostRepository.deleteById(id);
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.notFound().build();
    }
}

package com.lera.social_media_service.service;

import com.lera.social_media_service.entity.SocialMediaPost;
import com.lera.social_media_service.repository.SocialMediaPostRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
@Slf4j
public class PostSchedulerService {
    
    private final SocialMediaPostRepository socialMediaPostRepository;
    private final SocialMediaPublisher socialMediaPublisher;
    
    /**
     * Check for scheduled posts every minute and publish them
     */
    @Scheduled(fixedRate = 60000) // Every 1 minute
    public void processScheduledPosts() {
        LocalDateTime now = LocalDateTime.now();
        List<SocialMediaPost> postsToPublish = socialMediaPostRepository.findPostsReadyToPublish(now);
        
        for (SocialMediaPost post : postsToPublish) {
            // Atomically claim the post: only the runner that flips
            // scheduled -> publishing proceeds. Without this, two scheduler
            // instances (or the scheduler and a manual publish) both see the same
            // due row and post it twice to the connected networks.
            if (socialMediaPostRepository.claimScheduledForPublishing(post.getId()) == 0) {
                continue; // another instance/thread already took it
            }
            try {
                log.info("Publishing scheduled post: {}", post.getId());

                // Publish to each platform. The publisher does NOT throw when a platform is
                // skipped (not connected, auto-post off, not implemented) — it reports it in the
                // result map — so the post is only "published" if a platform really accepted it.
                Map<String, String> results = socialMediaPublisher.publishPost(post, false);

                if (SocialMediaPublisher.anyPosted(results)) {
                    post.setStatus("published");
                    post.setPublishedAt(LocalDateTime.now());
                    // Partial success: keep the reasons for the platforms that did not take it.
                    post.setPublishError(SocialMediaPublisher.allPosted(results)
                            ? null : SocialMediaPublisher.summarize(results));
                    socialMediaPostRepository.save(post);
                    log.info("Published scheduled post {} -> {}", post.getId(), results);
                } else {
                    post.setStatus("failed");
                    post.setPublishError(SocialMediaPublisher.summarize(results));
                    socialMediaPostRepository.save(post);
                    log.warn("Scheduled post {} was not published by any platform -> {}", post.getId(), results);
                }
            } catch (Exception e) {
                log.error("Failed to publish post: {}", post.getId(), e);
                post.setStatus("failed");
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                post.setPublishError(msg.length() > 250 ? msg.substring(0, 250) : msg);
                socialMediaPostRepository.save(post);
            }
        }
    }
    
    /**
     * Sync analytics from social platforms every hour
     */
    @Scheduled(fixedRate = 3600000) // Every 1 hour
    public void syncAnalytics() {
        log.info("Starting analytics sync...");
        // This would call external APIs to fetch updated metrics
        // Implementation depends on actual API integrations
    }
    
    /**
     * Refresh expired tokens daily
     */
    @Scheduled(cron = "0 0 3 * * ?") // 3 AM every day
    public void refreshExpiredTokens() {
        log.info("Checking for expired tokens...");
        // Implementation for token refresh
    }
}

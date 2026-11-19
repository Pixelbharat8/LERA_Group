package com.lera.social_media_service.service;

import com.lera.social_media_service.entity.SocialMediaPost;
import com.lera.social_media_service.entity.SocialPlatform;
import com.lera.social_media_service.repository.SocialMediaPostRepository;
import com.lera.social_media_service.repository.SocialPlatformRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The scheduler used to mark every due post "published" as long as the publisher did not
 * throw — and the publisher never throws for a skipped platform, it reports it. These tests
 * run the REAL SocialMediaPublisher (only the platform lookup and the provider HTTP clients
 * are mocked) so the scheduler is held to the publisher's actual return contract.
 */
@ExtendWith(MockitoExtension.class)
class PostSchedulerServiceTest {

    @Mock private SocialMediaPostRepository postRepository;
    @Mock private SocialPlatformRepository platformRepository;
    @Mock private FacebookApiClient facebookApiClient;
    @Mock private InstagramApiClient instagramApiClient;
    @Mock private TikTokApiClient tikTokApiClient;
    @Mock private YouTubeApiClient youTubeApiClient;

    private PostSchedulerService scheduler;

    @BeforeEach
    void setUp() {
        SocialMediaPublisher publisher = new SocialMediaPublisher(
                platformRepository, facebookApiClient, instagramApiClient, tikTokApiClient, youTubeApiClient);
        scheduler = new PostSchedulerService(postRepository, publisher);
    }

    private SocialMediaPost duePost(String... platforms) {
        SocialMediaPost post = SocialMediaPost.builder()
                .id(UUID.randomUUID()).content("Hello").platforms(platforms).status("scheduled").build();
        when(postRepository.findPostsReadyToPublish(any())).thenReturn(List.of(post));
        when(postRepository.claimScheduledForPublishing(post.getId())).thenReturn(1);
        return post;
    }

    private static SocialPlatform platform(String name, boolean connected, boolean autoPost, String token) {
        return SocialPlatform.builder().id(UUID.randomUUID()).platformName(name)
                .isConnected(connected).autoPost(autoPost).accessToken(token).build();
    }

    @Test
    void allPlatformsSkipped_isNotMarkedPublished() {
        SocialMediaPost post = duePost("Facebook", "Instagram");
        when(platformRepository.findByPlatformName("facebook"))
                .thenReturn(Optional.of(platform("facebook", false, false, null)));
        when(platformRepository.findByPlatformName("instagram")).thenReturn(Optional.empty());

        scheduler.processScheduledPosts();

        assertEquals("failed", post.getStatus());
        assertNull(post.getPublishedAt());
        assertNotNull(post.getPublishError());
        assertTrue(post.getPublishError().contains("facebook: skipped: not connected"), post.getPublishError());
        assertTrue(post.getPublishError().contains("instagram: skipped: platform not registered"), post.getPublishError());
        verify(postRepository).save(post);
        verify(facebookApiClient, never()).publishPost(any(), any());
    }

    @Test
    void connectedButAutoPostOff_isNotMarkedPublished() {
        SocialMediaPost post = duePost("facebook");
        when(platformRepository.findByPlatformName("facebook"))
                .thenReturn(Optional.of(platform("facebook", true, false, "tok")));

        scheduler.processScheduledPosts();

        assertEquals("failed", post.getStatus());
        assertNull(post.getPublishedAt());
        assertEquals("facebook: skipped: auto-post off", post.getPublishError());
        verify(facebookApiClient, never()).publishPost(any(), any());
    }

    @Test
    void noPlatformsSelected_isNotMarkedPublished() {
        SocialMediaPost post = duePost();

        scheduler.processScheduledPosts();

        assertEquals("failed", post.getStatus());
        assertNull(post.getPublishedAt());
        assertEquals("no platforms specified", post.getPublishError());
    }

    @Test
    void oneAccepted_isPublished_andKeepsTheReasonForTheOther() {
        SocialMediaPost post = duePost("facebook", "instagram");
        SocialPlatform fb = platform("facebook", true, true, "tok");
        when(platformRepository.findByPlatformName("facebook")).thenReturn(Optional.of(fb));
        when(platformRepository.findByPlatformName("instagram"))
                .thenReturn(Optional.of(platform("instagram", false, false, null)));
        when(facebookApiClient.publishPost(post, fb)).thenReturn(Map.<String, Object>of("id", "123_456"));

        scheduler.processScheduledPosts();

        assertEquals("published", post.getStatus());
        assertNotNull(post.getPublishedAt());
        assertEquals("123_456", post.getFacebookPostId());
        assertNotNull(post.getPublishError());
        assertTrue(post.getPublishError().contains("instagram: skipped: not connected"), post.getPublishError());
        verify(postRepository).save(post);
    }

    @Test
    void everyPlatformAccepted_isPublishedWithNoError() {
        SocialMediaPost post = duePost("facebook");
        SocialPlatform fb = platform("facebook", true, true, "tok");
        when(platformRepository.findByPlatformName("facebook")).thenReturn(Optional.of(fb));
        when(facebookApiClient.publishPost(post, fb)).thenReturn(Map.<String, Object>of("id", "9_9"));

        scheduler.processScheduledPosts();

        assertEquals("published", post.getStatus());
        assertNotNull(post.getPublishedAt());
        assertNull(post.getPublishError());
    }

    @Test
    void providerRejects_isFailedWithTheProviderReason() {
        SocialMediaPost post = duePost("facebook");
        SocialPlatform fb = platform("facebook", true, true, "tok");
        when(platformRepository.findByPlatformName("facebook")).thenReturn(Optional.of(fb));
        when(facebookApiClient.publishPost(post, fb)).thenThrow(new RuntimeException("token expired"));

        scheduler.processScheduledPosts();

        assertEquals("failed", post.getStatus());
        assertNull(post.getPublishedAt());
        assertEquals("facebook: error: token expired", post.getPublishError());
    }

    @Test
    void postClaimedByAnotherRunner_isLeftAlone() {
        SocialMediaPost post = SocialMediaPost.builder()
                .id(UUID.randomUUID()).content("Hello").platforms(new String[]{"facebook"}).status("scheduled").build();
        when(postRepository.findPostsReadyToPublish(any())).thenReturn(List.of(post));
        when(postRepository.claimScheduledForPublishing(post.getId())).thenReturn(0);

        scheduler.processScheduledPosts();

        assertEquals("scheduled", post.getStatus());
        verify(postRepository, never()).save(any());
    }
}

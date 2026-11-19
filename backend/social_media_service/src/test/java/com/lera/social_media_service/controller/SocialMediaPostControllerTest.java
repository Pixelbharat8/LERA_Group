package com.lera.social_media_service.controller;

import com.lera.social_media_service.entity.SocialMediaPost;
import com.lera.social_media_service.entity.SocialPlatform;
import com.lera.social_media_service.repository.SocialMediaPostRepository;
import com.lera.social_media_service.repository.SocialPlatformRepository;
import com.lera.social_media_service.security.AuthUser;
import com.lera.social_media_service.service.FacebookApiClient;
import com.lera.social_media_service.service.InstagramApiClient;
import com.lera.social_media_service.service.SocialMediaPublisher;
import com.lera.social_media_service.service.TikTokApiClient;
import com.lera.social_media_service.service.YouTubeApiClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * "Published" must mean a platform accepted the post. It used to be a string the client could
 * simply send on create. Runs the real SocialMediaPublisher; only the platform lookup and the
 * provider HTTP clients are mocked.
 */
@ExtendWith(MockitoExtension.class)
class SocialMediaPostControllerTest {

    @Mock private SocialMediaPostRepository postRepository;
    @Mock private SocialPlatformRepository platformRepository;
    @Mock private FacebookApiClient facebookApiClient;
    @Mock private InstagramApiClient instagramApiClient;
    @Mock private TikTokApiClient tikTokApiClient;
    @Mock private YouTubeApiClient youTubeApiClient;

    private SocialMediaPostController controller;

    private final UUID callerId = UUID.randomUUID();
    private final AuthUser chairman = AuthUser.builder().userId(callerId).roleName("CHAIRMAN").build();
    private final AuthUser staff = AuthUser.builder().userId(UUID.randomUUID()).roleName("STAFF").build();

    @BeforeEach
    void setUp() {
        controller = new SocialMediaPostController(postRepository, new SocialMediaPublisher(
                platformRepository, facebookApiClient, instagramApiClient, tikTokApiClient, youTubeApiClient));
    }

    private static SocialMediaPost body(String status) {
        SocialMediaPost p = new SocialMediaPost();
        p.setContent("Hello");
        p.setPlatforms(new String[]{"Facebook"});
        p.setStatus(status);
        return p;
    }

    @Test
    void create_withStatusPublished_isRejected_andNothingIsSaved() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.createPost(body("published"), chairman));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(postRepository, never()).save(any());
    }

    @Test
    void create_withStatusPublishedInAnyCase_isRejected() {
        assertThrows(ResponseStatusException.class, () -> controller.createPost(body("PUBLISHED"), chairman));
        assertThrows(ResponseStatusException.class, () -> controller.createPost(body("failed"), chairman));
        assertThrows(ResponseStatusException.class, () -> controller.createPost(body("publishing"), chairman));
        verify(postRepository, never()).save(any());
    }

    @Test
    void create_draft_ignoresClientSuppliedPublishOutcomeAndAuthor() {
        when(postRepository.save(any(SocialMediaPost.class))).thenAnswer(inv -> inv.getArgument(0));
        SocialMediaPost in = body(null);
        in.setId(UUID.randomUUID());
        in.setCreatedBy(UUID.randomUUID());
        in.setPublishedAt(LocalDateTime.now());
        in.setFacebookPostId("forged");

        SocialMediaPost saved = controller.createPost(in, chairman).getBody();

        assertNotNull(saved);
        assertEquals("draft", saved.getStatus());
        assertNull(saved.getId());
        assertEquals(callerId, saved.getCreatedBy());
        assertNull(saved.getPublishedAt());
        assertNull(saved.getFacebookPostId());
    }

    @Test
    void create_scheduledWithoutATime_isRejected() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.createPost(body("scheduled"), chairman));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(postRepository, never()).save(any());
    }

    @Test
    void create_byNonOrgWideRole_isForbidden() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.createPost(body("draft"), staff));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(postRepository, never()).save(any());
    }

    @Test
    void update_cannotMoveAPostToPublished() {
        UUID id = UUID.randomUUID();
        SocialMediaPost existing = body("draft");
        existing.setId(id);
        when(postRepository.findById(id)).thenReturn(Optional.of(existing));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.updatePost(id, body("published"), chairman));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertEquals("draft", existing.getStatus());
        verify(postRepository, never()).save(any());
    }

    @Test
    void update_resendingTheCurrentPublishedStatus_isAllowed() {
        UUID id = UUID.randomUUID();
        SocialMediaPost existing = body("published");
        existing.setId(id);
        when(postRepository.findById(id)).thenReturn(Optional.of(existing));
        when(postRepository.save(any(SocialMediaPost.class))).thenAnswer(inv -> inv.getArgument(0));

        SocialMediaPost details = body("PUBLISHED");
        details.setTitle("New title");
        SocialMediaPost saved = controller.updatePost(id, details, chairman).getBody();

        assertNotNull(saved);
        assertEquals("published", saved.getStatus());
        assertEquals("New title", saved.getTitle());
    }

    @Test
    void publish_noPlatformConnected_staysADraft_andSaysSo() {
        UUID id = UUID.randomUUID();
        SocialMediaPost existing = body("draft");
        existing.setId(id);
        when(postRepository.findById(id)).thenReturn(Optional.of(existing));
        when(postRepository.claimForManualPublish(id)).thenReturn(1);
        when(platformRepository.findByPlatformName("facebook")).thenReturn(Optional.of(
                SocialPlatform.builder().platformName("facebook").isConnected(false).build()));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.publishPost(id, chairman));

        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex.getStatusCode());
        assertNotNull(ex.getReason());
        assertTrue(ex.getReason().contains("no selected platform is connected"), ex.getReason());
        assertEquals("draft", existing.getStatus());
        assertNull(existing.getPublishedAt());
        assertEquals("facebook: skipped: not connected", existing.getPublishError());
        verify(postRepository).save(existing);
        verify(facebookApiClient, never()).publishPost(any(), any());
    }

    @Test
    void publish_platformAccepts_isPublished() {
        UUID id = UUID.randomUUID();
        SocialMediaPost existing = body("draft");
        existing.setId(id);
        SocialPlatform fb = SocialPlatform.builder().platformName("facebook")
                .isConnected(true).accessToken("tok").build();
        when(postRepository.findById(id)).thenReturn(Optional.of(existing));
        when(postRepository.claimForManualPublish(id)).thenReturn(1);
        when(platformRepository.findByPlatformName("facebook")).thenReturn(Optional.of(fb));
        when(facebookApiClient.publishPost(existing, fb)).thenReturn(Map.<String, Object>of("id", "1_2"));
        when(postRepository.save(any(SocialMediaPost.class))).thenAnswer(inv -> inv.getArgument(0));

        SocialMediaPost saved = controller.publishPost(id, chairman).getBody();

        assertNotNull(saved);
        assertEquals("published", saved.getStatus());
        assertNotNull(saved.getPublishedAt());
        assertNull(saved.getPublishError());
        assertEquals("1_2", saved.getFacebookPostId());
    }

    @Test
    void publish_platformRefuses_isFailed() {
        UUID id = UUID.randomUUID();
        SocialMediaPost existing = body("draft");
        existing.setId(id);
        SocialPlatform fb = SocialPlatform.builder().platformName("facebook")
                .isConnected(true).accessToken("tok").build();
        when(postRepository.findById(id)).thenReturn(Optional.of(existing));
        when(postRepository.claimForManualPublish(id)).thenReturn(1);
        when(platformRepository.findByPlatformName("facebook")).thenReturn(Optional.of(fb));
        when(facebookApiClient.publishPost(existing, fb)).thenThrow(new RuntimeException("token expired"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> controller.publishPost(id, chairman));

        assertEquals(HttpStatus.BAD_GATEWAY, ex.getStatusCode());
        assertEquals("failed", existing.getStatus());
        assertEquals("facebook: error: token expired", existing.getPublishError());
        assertNull(existing.getPublishedAt());
    }
}

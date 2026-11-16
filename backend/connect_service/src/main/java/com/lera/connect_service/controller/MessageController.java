package com.lera.connect_service.controller;

import com.lera.connect_service.entity.Notification;
import com.lera.connect_service.repository.NotificationRepository;
import com.lera.connect_service.security.AuthUser;
import com.lera.connect_service.security.ConnectSecurity;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import jakarta.validation.Valid;

import java.time.LocalDateTime;
import java.util.*;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Page;

/**
 * MessageController - provides messaging functionality for dashboards
 * Uses notifications as the underlying storage for messages
 */
@RestController
@RequestMapping("/api/messages")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class MessageController {
    
    /**
     * notifications has no sender column; a direct message records who sent it in the generic
     * reference pair (reference_type = MESSAGE_SENDER, reference_id = sender's users.id).
     */
    static final String SENDER_REFERENCE = "MESSAGE_SENDER";

    private final NotificationRepository notificationRepository;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    /**
     * Sender id -> {name, role} for the messages that recorded one, read from the shared users
     * table in ONE query (same approach ChatController uses for display names).
     */
    private Map<UUID, String[]> resolveSenders(List<Notification> notifications) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (Notification n : notifications) {
            if (SENDER_REFERENCE.equals(n.getReferenceType()) && n.getReferenceId() != null) {
                ids.add(n.getReferenceId());
            }
        }
        Map<UUID, String[]> out = new HashMap<>();
        if (ids.isEmpty()) {
            return out;
        }
        try {
            String placeholders = String.join(",", Collections.nCopies(ids.size(), "?::uuid"));
            Object[] args = ids.stream().map(UUID::toString).toArray();
            jdbcTemplate.query(
                    "SELECT u.id, u.fullname, u.email, "
                            + "(SELECT r.name FROM roles r WHERE r.id = u.role_id) AS role_name "
                            + "FROM users u WHERE u.id IN (" + placeholders + ")",
                    rs -> {
                        String fullname = rs.getString("fullname");
                        String name = fullname != null && !fullname.isBlank() ? fullname : rs.getString("email");
                        out.put(UUID.fromString(rs.getString("id")), new String[] {name, rs.getString("role_name")});
                    },
                    args);
        } catch (Exception e) {
            // Name lookup is best-effort: the inbox still lists without sender names.
        }
        return out;
    }

    private static void putSender(Map<String, Object> msg, Notification n, Map<UUID, String[]> senders) {
        if (!SENDER_REFERENCE.equals(n.getReferenceType()) || n.getReferenceId() == null) {
            return;
        }
        msg.put("senderId", n.getReferenceId());
        String[] s = senders.get(n.getReferenceId());
        if (s != null) {
            if (s[0] != null) msg.put("senderName", s[0]);
            if (s[1] != null) msg.put("senderRole", s[1]);
        }
    }
    
    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> getMessages(
            @RequestParam(required = false) UUID userId,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) Boolean unread,
            @AuthenticationPrincipal AuthUser authUser) {
        UUID effectiveUserId = ConnectSecurity.effectiveNotificationUserId(authUser, userId);

        List<Notification> notifications;
        if (Boolean.TRUE.equals(unread)) {
            notifications = notificationRepository.findByUserIdAndIsReadOrderByCreatedAtDesc(effectiveUserId, false);
        } else {
            notifications = notificationRepository.findByUserIdOrderByCreatedAtDesc(effectiveUserId);
        }
        if (role != null && !role.isBlank()) {
            String roleUpper = role.toUpperCase();
            notifications = notifications.stream()
                    .filter(n -> n.getType() != null && n.getType().toUpperCase().contains(roleUpper))
                    .toList();
        }
        
        Map<UUID, String[]> senders = resolveSenders(notifications);
        List<Map<String, Object>> messages = new ArrayList<>();
        for (Notification n : notifications) {
            Map<String, Object> msg = new HashMap<>();
            msg.put("id", n.getId());
            msg.put("userId", n.getUserId());
            msg.put("title", n.getTitle());
            msg.put("message", n.getMessage());
            msg.put("content", n.getMessage());
            msg.put("type", n.getType());
            msg.put("isRead", n.getIsRead());
            msg.put("read", n.getIsRead());
            msg.put("readAt", n.getReadAt());
            msg.put("createdAt", n.getCreatedAt());
            msg.put("date", n.getCreatedAt());
            msg.put("referenceType", n.getReferenceType());
            msg.put("referenceId", n.getReferenceId());
            putSender(msg, n, senders);
            messages.add(msg);
        }
        
        return ResponseEntity.ok(messages);
    }
    
    /**
     * Messages the caller sent. The sender is recorded on the row (MESSAGE_SENDER), so this is
     * what the "Sent" tab lists; recipient names come from the shared users table in one query.
     */
    @GetMapping("/sent")
    public ResponseEntity<List<Map<String, Object>>> getSentMessages(@AuthenticationPrincipal AuthUser authUser) {
        UUID self = ConnectSecurity.requireUserId(authUser);
        List<Notification> sent = notificationRepository
                .findByReferenceTypeAndReferenceIdOrderByCreatedAtDesc(SENDER_REFERENCE, self);
        Map<UUID, String> recipients = new HashMap<>();
        Set<UUID> ids = new LinkedHashSet<>();
        for (Notification n : sent) {
            if (n.getUserId() != null) ids.add(n.getUserId());
        }
        if (!ids.isEmpty()) {
            try {
                String placeholders = String.join(",", Collections.nCopies(ids.size(), "?::uuid"));
                jdbcTemplate.query(
                        "SELECT id, fullname, email FROM users WHERE id IN (" + placeholders + ")",
                        rs -> {
                            String fullname = rs.getString("fullname");
                            recipients.put(UUID.fromString(rs.getString("id")),
                                    fullname != null && !fullname.isBlank() ? fullname : rs.getString("email"));
                        },
                        ids.stream().map(UUID::toString).toArray());
            } catch (Exception e) {
                // Best-effort: the list still shows without recipient names.
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Notification n : sent) {
            Map<String, Object> msg = new HashMap<>();
            msg.put("id", n.getId());
            msg.put("title", n.getTitle());
            msg.put("message", n.getMessage());
            msg.put("createdAt", n.getCreatedAt());
            msg.put("isRead", n.getIsRead());
            msg.put("recipientId", n.getUserId());
            if (n.getUserId() != null && recipients.get(n.getUserId()) != null) {
                msg.put("recipientName", recipients.get(n.getUserId()));
            }
            out.add(msg);
        }
        return ResponseEntity.ok(out);
    }

    @GetMapping("/unread")
    public ResponseEntity<List<Map<String, Object>>> getUnreadMessages(
            @RequestParam(required = false) UUID userId,
            @AuthenticationPrincipal AuthUser authUser) {
        UUID effectiveUserId = ConnectSecurity.effectiveNotificationUserId(authUser, userId);

        List<Notification> notifications = notificationRepository
                .findByUserIdAndIsReadOrderByCreatedAtDesc(effectiveUserId, false);
        
        List<Map<String, Object>> messages = new ArrayList<>();
        for (Notification n : notifications) {
            Map<String, Object> msg = new HashMap<>();
            msg.put("id", n.getId());
            msg.put("userId", n.getUserId());
            msg.put("title", n.getTitle());
            msg.put("message", n.getMessage());
            msg.put("content", n.getMessage());
            msg.put("type", n.getType());
            msg.put("isRead", n.getIsRead());
            msg.put("createdAt", n.getCreatedAt());
            msg.put("date", n.getCreatedAt());
            messages.add(msg);
        }
        
        return ResponseEntity.ok(messages);
    }
    
    @GetMapping("/unread/count")
    public ResponseEntity<Map<String, Object>> getUnreadCount(
            @RequestParam(required = false) UUID userId,
            @AuthenticationPrincipal AuthUser authUser) {
        UUID effectiveUserId = ConnectSecurity.effectiveNotificationUserId(authUser, userId);
        long count = notificationRepository.countByUserIdAndIsRead(effectiveUserId, false);
        
        Map<String, Object> response = new HashMap<>();
        response.put("count", count);
        return ResponseEntity.ok(response);
    }
    
    @GetMapping("/{id}")
    public ResponseEntity<Map<String, Object>> getMessageById(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        return notificationRepository.findById(id)
                .map(n -> {
                    ConnectSecurity.assertCanAccessNotification(authUser, n);
                    Map<String, Object> msg = new HashMap<>();
                    msg.put("id", n.getId());
                    msg.put("userId", n.getUserId());
                    msg.put("title", n.getTitle());
                    msg.put("message", n.getMessage());
                    msg.put("content", n.getMessage());
                    msg.put("type", n.getType());
                    msg.put("isRead", n.getIsRead());
                    msg.put("readAt", n.getReadAt());
                    msg.put("createdAt", n.getCreatedAt());
                    return ResponseEntity.ok(msg);
                })
                .orElse(ResponseEntity.notFound().build());
    }
    
    @PutMapping("/{id}/read")
    public ResponseEntity<Map<String, Object>> markAsRead(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        return notificationRepository.findById(id)
                .map(n -> {
                    ConnectSecurity.assertCanAccessNotification(authUser, n);
                    n.setIsRead(true);
                    n.setReadAt(LocalDateTime.now());
                    notificationRepository.save(n);
                    
                    Map<String, Object> msg = new HashMap<>();
                    msg.put("id", n.getId());
                    msg.put("isRead", true);
                    msg.put("readAt", n.getReadAt());
                    msg.put("message", "Marked as read");
                    return ResponseEntity.ok(msg);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    /**
     * Mark message as read - PATCH method
     * Frontend calls: PATCH /api/messages/{id}/read
     */
    @PatchMapping("/{id}/read")
    public ResponseEntity<Map<String, Object>> markAsReadPatch(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        return markAsRead(id, authUser);
    }

    /**
     * Star/unstar a message
     * Frontend calls: PATCH /api/messages/{id}/star
     */
    @PatchMapping("/{id}/star")
    public ResponseEntity<Map<String, Object>> toggleStar(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        return notificationRepository.findById(id)
                .map(n -> {
                    ConnectSecurity.assertCanAccessNotification(authUser, n);
                    // Toggle star status (using type field or a dedicated field)
                    boolean isStarred = "STARRED".equals(n.getType()) || 
                                       (n.getType() != null && n.getType().contains("STARRED"));
                    if (isStarred) {
                        n.setType(n.getType().replace("STARRED", "MESSAGE"));
                    } else {
                        n.setType("STARRED");
                    }
                    notificationRepository.save(n);
                    
                    Map<String, Object> response = new HashMap<>();
                    response.put("id", n.getId());
                    response.put("starred", !isStarred);
                    response.put("message", isStarred ? "Unstarred" : "Starred");
                    return ResponseEntity.ok(response);
                })
                .orElse(ResponseEntity.notFound().build());
    }
    
    @PostMapping
    public ResponseEntity<Map<String, Object>> createMessage(
            @Valid @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthUser authUser) {
        Notification notification = new Notification();

        UUID recipientId = null;
        if (body.get("userId") != null) {
            recipientId = UUID.fromString(body.get("userId").toString());
        }
        // Send guard, not the inbox read guard: staff may message another user.
        UUID effectiveRecipient = ConnectSecurity.assertCanSendMessage(authUser, recipientId);
        notification.setUserId(effectiveRecipient);
        // Record who sent it so the recipient's inbox can show a real sender.
        notification.setReferenceType(SENDER_REFERENCE);
        notification.setReferenceId(authUser.getUserId());
        notification.setTitle((String) body.getOrDefault("title", "New Message"));
        notification.setMessage((String) body.getOrDefault("message", 
                                (String) body.getOrDefault("content", "")));
        notification.setType((String) body.getOrDefault("type", "MESSAGE"));
        notification.setIsRead(false);
        
        Notification saved = notificationRepository.save(notification);
        
        Map<String, Object> response = new HashMap<>();
        response.put("id", saved.getId());
        response.put("userId", saved.getUserId());
        response.put("title", saved.getTitle());
        response.put("message", saved.getMessage());
        response.put("type", saved.getType());
        response.put("createdAt", saved.getCreatedAt());
        response.put("senderId", saved.getReferenceId());
        
        return ResponseEntity.ok(response);
    }
    
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteMessage(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthUser authUser) {
        return notificationRepository.findById(id)
                .map(n -> {
                    ConnectSecurity.assertCanAccessNotification(authUser, n);
                    notificationRepository.deleteById(id);
                    return ResponseEntity.noContent().<Void>build();
                })
                .orElse(ResponseEntity.notFound().build());
    }
}

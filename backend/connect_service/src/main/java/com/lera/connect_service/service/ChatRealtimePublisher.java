package com.lera.connect_service.service;

import com.lera.connect_service.entity.ChatMessage;
import com.lera.connect_service.repository.ConversationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.Map;

/**
 * Pushes saved chat messages to STOMP subscribers on /topic/chat/{conversationId}.
 *
 * <p>A group chat is addressed by the client with the GROUP id (that is the id it opens, sends to
 * and subscribes on), while messages are stored under the backing conversation's own id. Publishing
 * only to the conversation id meant group subscribers never received a frame and saw new messages
 * only on the polling fallback. For a group-backed conversation the same payload is therefore also
 * published on /topic/chat/{groupId}.</p>
 */
@Service
@RequiredArgsConstructor
public class ChatRealtimePublisher {

    private final SimpMessagingTemplate messagingTemplate;
    private final ConversationRepository conversationRepository;

    public void publishMessage(ChatMessage saved) {
        if (saved == null || saved.getLeadId() == null || saved.getId() == null) {
            return;
        }
        String conversationId = saved.getLeadId().toString();
        Map<String, Object> payload = new HashMap<>();
        payload.put("id", saved.getId().toString());
        payload.put("conversationId", conversationId);
        if (saved.getSenderId() != null) {
            payload.put("senderId", saved.getSenderId().toString());
        }
        payload.put("message", saved.getMessage());
        payload.put("messageType", saved.getMessageType() != null ? saved.getMessageType() : "TEXT");
        if (saved.getAttachmentUrl() != null) {
            payload.put("attachmentUrl", saved.getAttachmentUrl());
        }
        if (saved.getReplyToId() != null) {
            payload.put("replyToId", saved.getReplyToId().toString());
        }
        if (saved.getReplyPreview() != null) {
            payload.put("replyPreview", saved.getReplyPreview());
        }
        if (saved.getForwardedFromId() != null) {
            payload.put("forwardedFromId", saved.getForwardedFromId().toString());
        }
        if (saved.getSentAt() != null) {
            payload.put("sentAt", saved.getSentAt().toString());
        }
        payload.put("isRead", Boolean.TRUE.equals(saved.getIsRead()));
        messagingTemplate.convertAndSend("/topic/chat/" + conversationId, payload);

        try {
            conversationRepository.findById(saved.getLeadId())
                    .map(c -> c.getGroupId())
                    .filter(groupId -> !groupId.equals(saved.getLeadId()))
                    .ifPresent(groupId -> {
                        Map<String, Object> groupPayload = new HashMap<>(payload);
                        groupPayload.put("groupId", groupId.toString());
                        messagingTemplate.convertAndSend("/topic/chat/" + groupId, groupPayload);
                    });
        } catch (Exception e) {
            // Realtime delivery is best-effort; the message is already saved and polling still shows it.
        }
    }
}

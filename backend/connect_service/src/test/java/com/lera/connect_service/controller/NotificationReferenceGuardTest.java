package com.lera.connect_service.controller;

import com.lera.connect_service.entity.Notification;
import com.lera.connect_service.security.AuthUser;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * MESSAGE_SENDER names who sent a message and is shown to the recipient as the sender. The general
 * notification endpoint accepts a caller-supplied reference, so without this guard a parent could
 * post a message that displays as coming from the CEO.
 */
class NotificationReferenceGuardTest {

    private static AuthUser caller(UUID id) {
        return AuthUser.builder().userId(id).roleName("PARENT").build();
    }

    @Test
    void aClaimedSenderIsAlwaysTheCaller() {
        UUID me = UUID.randomUUID();
        UUID ceo = UUID.randomUUID();
        Notification n = new Notification();
        n.setReferenceType("MESSAGE_SENDER");
        n.setReferenceId(ceo);
        assertEquals(me, NotificationController.safeReferenceId(caller(me), n));
        n.setReferenceType("message_sender");
        assertEquals(me, NotificationController.safeReferenceId(caller(me), n));
    }

    @Test
    void broadcastHistoryRowsCannotBeWrittenHere() {
        Notification n = new Notification();
        n.setReferenceType("broadcast_log");
        n.setReferenceId(UUID.randomUUID());
        assertThrows(ResponseStatusException.class,
                () -> NotificationController.safeReferenceId(caller(UUID.randomUUID()), n));
    }

    @Test
    void ordinaryReferencesPassThrough() {
        UUID ref = UUID.randomUUID();
        Notification n = new Notification();
        n.setReferenceType("meeting");
        n.setReferenceId(ref);
        assertEquals(ref, NotificationController.safeReferenceId(caller(UUID.randomUUID()), n));
    }
}

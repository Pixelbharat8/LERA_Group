package com.lera.connect_service.service;

import com.lera.connect_service.entity.Followup;
import com.lera.connect_service.entity.Lead;
import com.lera.connect_service.repository.FollowupRepository;
import com.lera.connect_service.repository.LeadRepository;
import com.lera.connect_service.service.messaging.OutboundMessagingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Auto-send for follow-up cadences. Every minute it fires due, not-yet-actioned SEQUENCE steps
 * (notes tagged "[Sequence name] ..." by sequence enrolment). A reminder a staff member created
 * by hand is never touched: it stays PENDING until a person completes it, so it can genuinely
 * become overdue, and its internal notes are never emailed or texted to a parent.
 * For each sequence step it:
 *  - notifies the assigned rep in-app (+ push) — always;
 *  - for an EMAIL step, emails the parent via EmailService (which actually sends when
 *    spring.mail.enabled=true, otherwise logs — no fabricated delivery);
 *  - SMS/Zalo steps are notified to the rep to action (no provider wired yet);
 *  - marks the step DONE (or FAILED on error).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class FollowupScheduler {

    private final FollowupRepository followupRepository;
    private final LeadRepository leadRepository;
    private final NotificationService notificationService;
    private final EmailService emailService;
    private final OutboundMessagingService outboundMessagingService;

    @Scheduled(fixedRate = 60_000)
    @Transactional
    public void processDueFollowups() {
        LocalDateTime now = LocalDateTime.now();
        // Bounded, oldest-first so a backlog drains over several ticks rather than firing at once.
        List<Followup> due = followupRepository
                .findTop100ByStatusAndScheduledAtLessThanEqualAndNotesStartingWithOrderByScheduledAtAsc(
                        "PENDING", now, "[")
                .stream()
                .filter(f -> isSequenceStep(f.getNotes()))
                .toList();
        if (due.isEmpty()) return;

        LocalDateTime staleBefore = now.minusDays(7);
        int sent = 0, skipped = 0;
        for (Followup f : due) {
            // Don't fire steps that are days overdue (e.g. a long-dormant lead) — skip them quietly.
            if (f.getScheduledAt() != null && f.getScheduledAt().isBefore(staleBefore)) {
                f.setStatus("SKIPPED");
                followupRepository.save(f);
                skipped++;
                continue;
            }
            try {
                Lead lead = f.getLeadId() != null ? leadRepository.findById(f.getLeadId()).orElse(null) : null;
                String who = lead == null ? "lead"
                        : (lead.getStudentName() != null ? lead.getStudentName() : lead.getParentName());
                String body = stripTag(f.getNotes());

                // 1) Notify the owning rep (assigned user, else the lead's owner).
                UUID rep = f.getUserId() != null ? f.getUserId() : (lead != null ? lead.getAssignedTo() : null);
                if (rep != null) {
                    notificationService.createNotification(
                            rep,
                            "Follow-up due: " + f.getActionType(),
                            body + " — " + who,
                            "FOLLOWUP");
                }

                // 2) Send on the step's channel. EMAIL -> EmailService; SMS/ZALO -> the outbound
                //    messaging service (real provider when configured, recorded + skipped otherwise).
                String channel = f.getActionType() == null ? "" : f.getActionType().toUpperCase();
                if ("EMAIL".equals(channel)
                        && lead != null && lead.getParentEmail() != null && !lead.getParentEmail().isBlank()) {
                    emailService.sendSimpleEmail(lead.getParentEmail(), "LERA Academy", body);
                } else if ("SMS".equals(channel) || "ZALO".equals(channel)) {
                    outboundMessagingService.send(
                            f.getLeadId(),
                            lead != null ? lead.getParentPhone() : null,
                            channel, body, null);
                }

                f.setStatus("DONE");
                followupRepository.save(f);
                sent++;
            } catch (Exception e) {
                log.error("Failed to process follow-up {}: {}", f.getId(), e.getMessage());
                f.setStatus("FAILED");
                followupRepository.save(f);
            }
        }
        log.info("Auto-send: sent {} due follow-up(s), skipped {} stale", sent, skipped);
    }

    private static final java.util.regex.Pattern SEQUENCE_TAG =
            java.util.regex.Pattern.compile("^\\[[^\\]]+\\]\\s*");

    /** True only for steps created by sequence enrolment, which prefixes notes with "[Sequence name] ". */
    static boolean isSequenceStep(String notes) {
        return notes != null && SEQUENCE_TAG.matcher(notes).find();
    }

    /** Drop a leading "[Sequence name] " tag for the outbound message. */
    private static String stripTag(String notes) {
        if (notes == null) return "Follow-up from LERA Academy";
        return notes.replaceFirst("^\\[[^\\]]*\\]\\s*", "");
    }
}

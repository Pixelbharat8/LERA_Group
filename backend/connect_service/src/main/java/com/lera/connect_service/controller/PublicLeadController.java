package com.lera.connect_service.controller;

import com.lera.connect_service.dto.PublicLeadRequest;
import com.lera.connect_service.entity.Lead;
import com.lera.connect_service.repository.LeadRepository;
import com.lera.connect_service.service.NotificationService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.stream.Collectors;

/**
 * Public (unauthenticated) lead capture for marketing site, placement quiz, and trial booking.
 * Staff CRM continues to use {@link LeadController}.
 */
@RestController
@RequestMapping("/api/public/leads")
@RequiredArgsConstructor
@Slf4j
public class PublicLeadController {

    private final LeadRepository leadRepository;
    private final NotificationService notificationService;
    private final com.lera.connect_service.service.LeadScoringService leadScoringService;
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;
    private final ConcurrentMap<String, Deque<Long>> submissionsByClient = new ConcurrentHashMap<>();
    /** Global backstop window: bounds total public leads even if per-IP keys are evaded. */
    private final Deque<Long> globalSubmissions = new ArrayDeque<>();

    /** Comma-separated UUIDs to notify when a public lead arrives (e.g. center managers). */
    @Value("${connect.public-lead.notify-user-ids:}")
    private String notifyUserIdsRaw;

    @Value("${connect.public-lead.rate-limit.max-submissions:5}")
    private int maxLeadSubmissions;

    @Value("${connect.public-lead.rate-limit.window-seconds:600}")
    private long rateLimitWindowSeconds;

    /** Max total public leads accepted across ALL clients within the window (anti-flood backstop). */
    @Value("${connect.public-lead.rate-limit.max-global:200}")
    private int maxGlobalSubmissions;

    @PostMapping
    public ResponseEntity<Map<String, Object>> submitLead(
            @Valid @RequestBody PublicLeadRequest req,
            HttpServletRequest request) {
        String clientKey = clientKey(request);
        if (isHoneypotFilled(req)) {
            log.info("Ignored public lead honeypot submission client={}", clientKey);
            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "message", "Thank you — we will contact you shortly."
            ));
        }
        if (!allowSubmission(clientKey) || !allowGlobalSubmission()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many lead requests. Please try again later.");
        }

        String notes = buildNotesWithPlacement(req);
        String phone = req.getParentPhone() != null && !req.getParentPhone().isBlank()
                ? req.getParentPhone().trim()
                : "—";
        Lead lead = Lead.builder()
                .centerId(resolveCenterId(req.getCenterId()))
                .parentName(stripTags(req.getParentName().trim()))
                .parentPhone(phone)
                .parentEmail(req.getParentEmail() != null ? req.getParentEmail().trim() : null)
                .studentName(stripTags(req.getStudentName() != null ? req.getStudentName().trim() : null))
                .studentAge(req.getStudentAge())
                .interestedProgramId(knownProgramId(req.getInterestedProgramId()))
                .preferredSchedule(stripTags(req.getPreferredSchedule()))
                .notes(notes == null || notes.isBlank() ? null : stripTags(notes))
                .status("NEW")
                .utmSource(req.getUtmSource() != null ? req.getUtmSource() : "website")
                .utmMedium(req.getUtmMedium())
                .utmCampaign(req.getUtmCampaign())
                .createdAt(LocalDateTime.now())
                .updatedAt(LocalDateTime.now())
                .build();

        // Duplicate detection: flag if another still-open lead shares this phone number.
        if (!"—".equals(phone)) {
            leadRepository.findByParentPhoneOrderByCreatedAtDesc(phone).stream()
                    .filter(l -> !"CONVERTED".equals(l.getStatus()) && !"LOST".equals(l.getStatus()))
                    .findFirst()
                    .ifPresent(prev -> {
                        lead.setDuplicate(true);
                        lead.setDuplicateOfLeadId(prev.getId());
                    });
        }
        // Lead scoring (hot/warm/cold)
        leadScoringService.apply(lead);

        Lead saved = leadRepository.save(lead);
        log.info("Public lead created id={} campaign={} score={} dup={}",
                saved.getId(), saved.getUtmCampaign(), saved.getScore(), saved.getDuplicate());

        List<UUID> notifyIds = parseNotifyIds();
        if (!notifyIds.isEmpty()) {
            String title = "New website lead";
            String titleVi = "Khách hàng mới từ website";
            String msg = String.format("%s · %s", saved.getParentName(), saved.getParentPhone());
            if (saved.getNotes() != null && !saved.getNotes().isBlank()) {
                String snippet = saved.getNotes().length() > 200
                        ? saved.getNotes().substring(0, 200) + "…"
                        : saved.getNotes();
                msg = msg + " — " + snippet;
            }
            for (UUID uid : notifyIds) {
                notificationService.createNotificationWithVi(uid, title, titleVi, msg, msg,
                        "info", "lead", saved.getId());
            }
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "id", saved.getId().toString(),
                "message", "Thank you — we will contact you shortly."
        ));
    }

    /**
     * The centre a public lead belongs to, when that is unambiguous.
     *
     * None of the eight public entry points (contact, enroll, book-trial, placement, corporate,
     * blog, course pages, homepage) sends a centreId, so every website enquiry was stored with
     * center_id NULL. Lead reads are centre-scoped: ConnectSecurity.assertCanAccessLead rejects a
     * lead whose centre does not match the caller's JWT centre, and effectiveCenterId refuses a
     * caller with no JWT centre outright. Only org-wide roles (Chairman/CEO/Director/SuperAdmin)
     * can see an unassigned lead — so the centre staff who actually return enquiries saw none of
     * them and their needs-contact SLA queue was permanently empty. Measured, not inferred: a
     * lead submitted through the real contact form came back 403 "JWT must include centerId" for
     * a STAFF caller.
     *
     * Resolved here rather than in each form, because that covers every channel present and
     * future and does not trust a centre id supplied by an anonymous caller. Read straight from
     * the shared database, as PermissionGateFilter already reads identity's user_permissions.
     *
     * Deliberately conservative: only when EXACTLY ONE active centre exists. With none, or with
     * several, there is no right answer to guess, so the lead stays unassigned for org-wide
     * triage — the previous behaviour, not a regression.
     */
    private UUID soleActiveCenterId() {
        try {
            List<UUID> ids = jdbc.query(
                    "SELECT id FROM centers WHERE status = 'ACTIVE' LIMIT 2",
                    (rs, i) -> (UUID) rs.getObject(1));
            return ids.size() == 1 ? ids.get(0) : null;
        } catch (Exception e) {
            // Never fail lead capture over this: an unassigned lead is recoverable, a lost one is not.
            log.warn("Could not resolve the sole active centre for a public lead: {}", e.toString());
            return null;
        }
    }

    /**
     * The website forms now send the centre / programme the visitor picked. Both ids come from an
     * anonymous caller and both columns carry foreign keys, so an id that does not exist would fail
     * the insert and lose the enquiry. Keep an id only when it is real; otherwise fall back to the
     * conservative rule above (centre) or to none (programme).
     */
    private UUID resolveCenterId(UUID requested) {
        if (requested != null && exists("SELECT 1 FROM centers WHERE id = ? AND status = 'ACTIVE'", requested)) {
            return requested;
        }
        return soleActiveCenterId();
    }

    private UUID knownProgramId(UUID requested) {
        if (requested == null) return null;
        return exists("SELECT 1 FROM course_programs WHERE id = ?", requested) ? requested : null;
    }

    private boolean exists(String sql, UUID id) {
        try {
            return !jdbc.queryForList(sql + " LIMIT 1", id).isEmpty();
        } catch (Exception e) {
            log.warn("Could not validate a public lead reference id: {}", e.toString());
            return false;
        }
    }

    private boolean allowSubmission(String clientKey) {
        int max = Math.max(1, maxLeadSubmissions);
        long windowMillis = Math.max(60, rateLimitWindowSeconds) * 1000L;
        long now = System.currentTimeMillis();
        long cutoff = now - windowMillis;
        Deque<Long> submissions = submissionsByClient.computeIfAbsent(clientKey, ignored -> new ArrayDeque<>());
        synchronized (submissions) {
            while (!submissions.isEmpty() && submissions.peekFirst() < cutoff) {
                submissions.removeFirst();
            }
            if (submissions.size() >= max) {
                return false;
            }
            submissions.addLast(now);
        }
        cleanupOldRateLimitEntries(cutoff);
        return true;
    }

    private boolean allowGlobalSubmission() {
        int max = Math.max(1, maxGlobalSubmissions);
        long windowMillis = Math.max(60, rateLimitWindowSeconds) * 1000L;
        long now = System.currentTimeMillis();
        long cutoff = now - windowMillis;
        synchronized (globalSubmissions) {
            while (!globalSubmissions.isEmpty() && globalSubmissions.peekFirst() < cutoff) {
                globalSubmissions.removeFirst();
            }
            if (globalSubmissions.size() >= max) {
                return false;
            }
            globalSubmissions.addLast(now);
        }
        return true;
    }

    private void cleanupOldRateLimitEntries(long cutoff) {
        if (submissionsByClient.size() < 1_000) {
            return;
        }
        submissionsByClient.entrySet().removeIf(entry -> {
            Deque<Long> submissions = entry.getValue();
            synchronized (submissions) {
                while (!submissions.isEmpty() && submissions.peekFirst() < cutoff) {
                    submissions.removeFirst();
                }
                return submissions.isEmpty();
            }
        });
    }

    /**
     * Defensive strip of HTML/script from public-submitted free text before it is stored and
     * later rendered in the staff CRM (prevents stored XSS via the public lead form). These are
     * plain-text fields, so removing tag markup is lossless for legitimate input.
     */
    private static String stripTags(String value) {
        if (value == null) {
            return null;
        }
        return value.replaceAll("<[^>]*>", "").replace("<", "").replace(">", "").trim();
    }

    private static boolean isHoneypotFilled(PublicLeadRequest req) {
        return req.getWebsite() != null && !req.getWebsite().isBlank();
    }

    private static String clientKey(HttpServletRequest request) {
        // X-Forwarded-For is a client-supplied list that the trusted reverse proxy (NGINX)
        // APPENDS the real TCP source to. The leftmost entries are attacker-controllable, so
        // we take the RIGHTMOST entry — the IP observed by our proxy — which cannot be spoofed
        // by the client. Using the leftmost entry let attackers rotate the header to bypass
        // the per-IP rate limit.
        String forwardedFor = request.getHeader("X-Forwarded-For");
        if (forwardedFor != null && !forwardedFor.isBlank()) {
            String[] hops = forwardedFor.split(",");
            String last = hops[hops.length - 1].trim();
            if (!last.isEmpty()) {
                return last;
            }
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        String remoteAddr = request.getRemoteAddr();
        return remoteAddr == null || remoteAddr.isBlank() ? "unknown" : remoteAddr;
    }

    /** Merges informal placement quiz fields into notes so CRM can filter before StudentSkillLevel exists. */
    private static String buildNotesWithPlacement(PublicLeadRequest req) {
        String base = req.getNotes() != null ? req.getNotes().trim() : "";
        StringBuilder p = new StringBuilder();
        if (req.getPlacementScoreOutOf16() != null) {
            p.append("[placement] scoreOutOf16=").append(req.getPlacementScoreOutOf16()).append("/16");
        }
        if (req.getPlacementTrackEn() != null && !req.getPlacementTrackEn().isBlank()) {
            if (p.length() > 0) {
                p.append("; ");
            }
            p.append("trackEn=").append(req.getPlacementTrackEn().trim());
        }
        if (req.getPlacementTrackVi() != null && !req.getPlacementTrackVi().isBlank()) {
            if (p.length() > 0) {
                p.append("; ");
            }
            p.append("trackVi=").append(req.getPlacementTrackVi().trim());
        }
        if (req.getPlacementCefrOrBand() != null && !req.getPlacementCefrOrBand().isBlank()) {
            if (p.length() > 0) {
                p.append("; ");
            }
            p.append("band=").append(req.getPlacementCefrOrBand().trim());
        }
        if (p.length() == 0) {
            return base.isEmpty() ? null : base;
        }
        if (base.isEmpty()) {
            return p.toString();
        }
        return p + "\n" + base;
    }

    /**
     * Who to alert on a new public lead. Chairman-configurable via the {@code lead_alert_user_ids}
     * CMS setting (Dashboard → CRM → New-enquiry alerts) MERGED with the deploy-time
     * {@code connect.public-lead.notify-user-ids} property. Bad UUIDs are skipped, not thrown.
     */
    private List<UUID> parseNotifyIds() {
        java.util.LinkedHashSet<UUID> ids = new java.util.LinkedHashSet<>();
        for (String raw : new String[]{ readLeadAlertSetting(), notifyUserIdsRaw }) {
            if (raw == null || raw.isBlank()) continue;
            for (String part : raw.split(",")) {
                String s = part.trim();
                if (s.isEmpty()) continue;
                try {
                    ids.add(UUID.fromString(s));
                } catch (IllegalArgumentException ignore) {
                    log.warn("Skipping invalid lead-alert recipient id: {}", s);
                }
            }
        }
        return new java.util.ArrayList<>(ids);
    }

    /** Chairman-set recipient list from cms_settings; null/empty if unset or on any DB error. */
    private String readLeadAlertSetting() {
        try {
            List<String> r = jdbc.queryForList(
                    "SELECT setting_value FROM cms_settings WHERE setting_key = 'lead_alert_user_ids' LIMIT 1",
                    String.class);
            return r.isEmpty() ? null : r.get(0);
        } catch (Exception e) {
            return null;
        }
    }
}

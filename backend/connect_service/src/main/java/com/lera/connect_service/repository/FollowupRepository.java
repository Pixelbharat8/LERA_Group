package com.lera.connect_service.repository;

import com.lera.connect_service.entity.Followup;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Repository
public interface FollowupRepository extends JpaRepository<Followup, UUID> {

    /** Due, not-yet-actioned cadence steps — the auto-send scheduler picks these up.
     *  Bounded + oldest-first so a backlog drains steadily instead of firing all at once. */
    List<Followup> findTop100ByStatusAndScheduledAtLessThanEqualOrderByScheduledAtAsc(String status, LocalDateTime when);

    /**
     * Same, restricted to automated sequence steps. Sequence enrolment writes notes as
     * "[Sequence name] step text"; a reminder a person typed has no such prefix and must never
     * be picked up by auto-send. Filtered in the query so manual reminders cannot fill the
     * 100-row window and starve real sequence steps.
     */
    List<Followup> findTop100ByStatusAndScheduledAtLessThanEqualAndNotesStartingWithOrderByScheduledAtAsc(
            String status, LocalDateTime when, String notesPrefix);

    List<Followup> findByLeadId(UUID leadId);
    
    List<Followup> findByLeadIdOrderByCreatedAtDesc(UUID leadId);
    
    List<Followup> findByUserIdOrderByCreatedAtDesc(UUID userId);

    @Query("SELECT f FROM Followup f WHERE f.leadId IN "
            + "(SELECT l.id FROM Lead l WHERE l.centerId = :centerId) ORDER BY f.createdAt DESC")
    List<Followup> findByLeadCenterId(@Param("centerId") UUID centerId);
}

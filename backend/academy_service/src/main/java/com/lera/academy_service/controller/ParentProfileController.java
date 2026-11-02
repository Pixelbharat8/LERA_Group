package com.lera.academy_service.controller;

import com.lera.academy_service.entity.ParentProfile;
import com.lera.academy_service.entity.Student;
import com.lera.academy_service.entity.StudentParent;
import com.lera.academy_service.repository.ParentProfileRepository;
import com.lera.academy_service.repository.StudentParentRepository;
import com.lera.academy_service.repository.StudentRepository;
import com.lera.academy_service.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import jakarta.validation.Valid;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Page;

@RestController
@RequestMapping("/api/parents")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','TEACHER','STAFF','STUDENT','PARENT')")
public class ParentProfileController {
    
    private final ParentProfileRepository parentProfileRepository;
    private final StudentParentRepository studentParentRepository;
    private final StudentRepository studentRepository;
    private final JdbcTemplate jdbcTemplate;

    /**
     * A parent's name, email and phone live on their USER record — a ParentProfile carries only
     * the profile extras (occupation, company, notes) plus the userId that links the two. The
     * admin list rendered fullName/email/phone straight off these rows, so every parent appeared
     * with a blank name, blank email and blank phone.
     *
     * Resolve them here in one query, the way ClassController#withDisplayNames does. academy and
     * identity share the database, and this controller already reaches across it for students.
     */
    private List<Map<String, Object>> withUserDetails(List<ParentProfile> profiles) {
        if (profiles.isEmpty()) return List.of();
        List<UUID> userIds = profiles.stream().map(ParentProfile::getUserId)
                .filter(java.util.Objects::nonNull).distinct().toList();

        Map<UUID, Map<String, Object>> users = new java.util.HashMap<>();
        if (!userIds.isEmpty()) {
            String ph = userIds.stream().map(x -> "?").collect(Collectors.joining(","));
            jdbcTemplate.query(
                    "SELECT id, fullname, email, phone, status FROM users WHERE id IN (" + ph + ")",
                    (java.sql.ResultSet rs) -> {
                        Map<String, Object> u = new LinkedHashMap<>();
                        u.put("fullName", rs.getString("fullname"));
                        u.put("email", rs.getString("email"));
                        u.put("phone", rs.getString("phone"));
                        u.put("status", rs.getString("status"));
                        users.put(rs.getObject("id", UUID.class), u);
                    }, userIds.toArray());
        }

        // How many children each parent is linked to — the list shows a count per row.
        Map<UUID, Integer> childCounts = new java.util.HashMap<>();
        if (!userIds.isEmpty()) {
            String ph = userIds.stream().map(x -> "?").collect(Collectors.joining(","));
            jdbcTemplate.query(
                    "SELECT parent_id, COUNT(*) AS n FROM student_parents WHERE parent_id IN (" + ph + ")"
                            + " GROUP BY parent_id",
                    (java.sql.ResultSet rs) -> {
                        childCounts.put(rs.getObject("parent_id", UUID.class), rs.getInt("n"));
                    }, userIds.toArray());
        }

        List<Map<String, Object>> out = new java.util.ArrayList<>();
        for (ParentProfile p : profiles) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", p.getId());
            m.put("userId", p.getUserId());
            m.put("occupation", p.getOccupation());
            m.put("company", p.getCompany());
            m.put("notes", p.getNotes());
            m.put("preferredContactMethod", p.getPreferredContactMethod());
            m.put("preferredLanguage", p.getPreferredLanguage());
            m.put("createdAt", p.getCreatedAt());
            Map<String, Object> u = p.getUserId() == null ? Map.of() : users.getOrDefault(p.getUserId(), Map.of());
            m.put("fullName", u.get("fullName"));
            m.put("email", u.get("email"));
            m.put("phone", u.get("phone"));
            m.put("status", u.get("status"));
            m.put("childrenCount", p.getUserId() == null ? 0 : childCounts.getOrDefault(p.getUserId(), 0));
            out.add(m);
        }
        return out;
    }
    
    /**
     * Current user's parent profile (JWT {@code user_id} → {@link ParentProfile}).
     *
     * A parent user often has no ParentProfile row: the profile holds only optional extras
     * (occupation, company, notes), while the parent↔child link lives in {@code student_parents}
     * keyed on the USER id. When no row exists we return a minimal profile carrying just the
     * userId rather than 404 — the parent panel resolves everything else from that id, and the
     * old 404 was pure console/network noise on every parent page load (two requests each).
     */
    @GetMapping({"/self", "/me"})
    public ResponseEntity<ParentProfile> getParentSelf() {
        return CurrentUser.id()
                .map(uid -> parentProfileRepository.findByUserId(uid).orElseGet(() -> {
                    ParentProfile p = new ParentProfile();
                    p.setUserId(uid);
                    return p;
                }))
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.status(HttpStatus.UNAUTHORIZED).build());
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','TEACHER','STAFF')")
    public ResponseEntity<List<Map<String, Object>>> getAllParents(Pageable pageable) {
        return ResponseEntity.ok(withUserDetails(parentProfileRepository.findAll(pageable).getContent()));
    }
    
    @GetMapping("/{id}")
    public ResponseEntity<ParentProfile> getParentById(@PathVariable UUID id) {
        return parentProfileRepository.findById(id)
                .map(profile -> {
                    if (!CurrentUser.isStaff() && !CurrentUser.id().map(profile.getUserId()::equals).orElse(false)) {
                        throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                    }
                    return profile;
                })
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }
    
    @GetMapping("/user/{userId}")
    public ResponseEntity<ParentProfile> getParentByUserId(@PathVariable UUID userId) {
        if (!CurrentUser.isSelfOrStaff(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return parentProfileRepository.findByUserId(userId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    /**
     * All children linked to the given parent (by user id). Resolves the
     * many-to-many through {@code student_parents} and merges with the
     * legacy denormalized {@code Student.parentId} field so older data
     * doesn't get hidden. Each row is returned as a flat map containing
     * the student's id, full name, code, class — enough to drive the
     * parent-side UI without an N+1 follow-up fetch.
     *
     * <p>Authorization: parents can only call this for themselves; staff
     * roles can call it for any parent (used by support / admin views).
     */
    @GetMapping("/{userId}/children")
    public ResponseEntity<List<Map<String, Object>>> getChildren(@PathVariable UUID userId) {
        if (!CurrentUser.isSelfOrStaff(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }

        List<UUID> studentIds = studentParentRepository.findByParentId(userId).stream()
                .map(StudentParent::getStudentId)
                .collect(Collectors.toList());

        // De-duplicating LinkedHashMap so callers see a stable, ordered list
        // even when both link tables produce the same student.
        Map<UUID, Map<String, Object>> dedup = new LinkedHashMap<>();

        for (Student s : studentRepository.findAllById(studentIds)) {
            dedup.put(s.getId(), toView(s));
        }
        // Legacy: students that point at the parent directly via Student.parentId
        for (Student s : studentRepository.findByParentId(userId)) {
            dedup.putIfAbsent(s.getId(), toView(s));
        }
        return ResponseEntity.ok(List.copyOf(dedup.values()));
    }

    private static Map<String, Object> toView(Student s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", s.getId());
        m.put("fullname", s.getFullname());
        m.put("studentCode", s.getStudentCode());
        m.put("centerId", s.getCenterId());
        m.put("status", s.getStatus());
        m.put("avatarUrl", s.getAvatarUrl());
        return m;
    }
    
    @PostMapping
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','TEACHER','STAFF')")
    public ResponseEntity<ParentProfile> createParent(@Valid @RequestBody ParentProfile parent) {
        return ResponseEntity.ok(parentProfileRepository.save(parent));
    }
    
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','TEACHER','STAFF')")
    public ResponseEntity<ParentProfile> updateParent(@PathVariable UUID id, @Valid @RequestBody ParentProfile parentDetails) {
        return parentProfileRepository.findById(id).map(parent -> {
            if (parentDetails.getOccupation() != null) parent.setOccupation(parentDetails.getOccupation());
            if (parentDetails.getCompany() != null) parent.setCompany(parentDetails.getCompany());
            if (parentDetails.getEducationLevel() != null) parent.setEducationLevel(parentDetails.getEducationLevel());
            if (parentDetails.getPreferredContactMethod() != null) parent.setPreferredContactMethod(parentDetails.getPreferredContactMethod());
            if (parentDetails.getNotes() != null) parent.setNotes(parentDetails.getNotes());
            return ResponseEntity.ok(parentProfileRepository.save(parent));
        }).orElse(ResponseEntity.notFound().build());
    }
    
    @DeleteMapping("/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','TEACHER','STAFF')")
    public ResponseEntity<Void> deleteParent(@PathVariable UUID id) {
        if (parentProfileRepository.existsById(id)) {
            parentProfileRepository.deleteById(id);
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.notFound().build();
    }
}

package com.lera.academy_service.controller;

import com.lera.academy_service.entity.Student;
import com.lera.academy_service.entity.Enrollment;
import com.lera.academy_service.security.AcademyAuthorizationService;
import com.lera.academy_service.security.CurrentUser;
import com.lera.academy_service.service.StudentService;
import com.lera.academy_service.repository.EnrollmentRepository;
import com.lera.academy_service.repository.ClassRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import jakarta.validation.Valid;

import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.UUID;
import java.util.Collections;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/students")
@RequiredArgsConstructor
public class StudentController {
    
    private final StudentService studentService;
    private final com.lera.academy_service.repository.StudentRepository studentRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final ClassRepository classRepository;
    private final AcademyAuthorizationService authz;
    
    @GetMapping
    public ResponseEntity<List<Student>> getAllStudents(
            @RequestParam(required = false) UUID centerId,
            @RequestParam(required = false) UUID userId) {
        if (userId != null) {
            // Resolve the student record that belongs to a login (users.id → students.user_id).
            // A users.id is NOT a students.id; the user profile screen needs this to link to the
            // right student page. Returns an empty list when the user has no student record.
            return ResponseEntity.ok(studentService.findByUserId(userId)
                    .map(s -> {
                        authz.assertCanViewStudent(s.getId());
                        return List.of(s);
                    })
                    .orElse(List.of()));
        }
        UUID effCenter = authz.effectiveListCenterId(centerId);
        if (effCenter != null) {
            return ResponseEntity.ok(studentService.findByCenterId(effCenter));
        }
        authz.assertStaff();
        if (!authz.isOrgWide()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "centerId is required for student list queries unless you have an org-wide role");
        }
        return ResponseEntity.ok(studentService.findAll());
    }

    /** Current user's academy student row (JWT {@code user_id} → {@link Student}). */
    @GetMapping({"/self", "/me"})
    public ResponseEntity<Student> getStudentSelf() {
        return CurrentUser.id()
                .flatMap(studentService::findByUserId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }
    
    private static final java.util.regex.Pattern PHONE_CHARS =
            java.util.regex.Pattern.compile("^[0-9+()\\-.\\s]*$");

    /**
     * A student saves their OWN profile. There is no id in the path or body: the record is the
     * one whose {@code user_id} is the JWT user, so this cannot be pointed at anyone else. Only
     * phone, photo and emergency contact are accepted (see {@link StudentService.SelfProfileUpdate});
     * name, date of birth, centre, parent link and status remain staff-managed via PUT /{id}.
     */
    @PutMapping({"/self", "/me"})
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Student> updateStudentSelf(@RequestBody StudentService.SelfProfileUpdate body) {
        UUID uid = CurrentUser.id()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Nothing to update");
        }
        requirePhone(body.phone(), "Phone");
        requirePhone(body.emergencyContactPhone(), "Emergency contact phone");
        if (body.emergencyContactName() != null && body.emergencyContactName().trim().length() > 255) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Emergency contact name is too long");
        }
        if (body.avatarUrl() != null && !body.avatarUrl().isBlank()) {
            String url = body.avatarUrl().trim();
            // "//host/x" is protocol-relative, i.e. another site — only our own paths or https links.
            boolean okScheme = (url.startsWith("/") && !url.startsWith("//")) || url.startsWith("https://");
            if (!okScheme || url.length() > 2048) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Photo link is not valid");
            }
        }
        return studentService.updateSelf(uid, body)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    private static void requirePhone(String value, String label) {
        if (value == null) return;
        String v = value.trim();
        if (v.length() > 50 || !PHONE_CHARS.matcher(v).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, label + " is not a valid phone number");
        }
    }

    @GetMapping("/{id}")
    public ResponseEntity<Student> getStudentById(@PathVariable UUID id) {
        authz.assertCanViewStudent(id);
        return studentService.findById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }
    
    @GetMapping("/code/{code}")
    public ResponseEntity<Student> getStudentByCode(@PathVariable String code) {
        return studentService.findByCode(code)
                .map(s -> {
                    authz.assertCanViewStudent(s.getId());
                    return ResponseEntity.ok(s);
                })
                .orElse(ResponseEntity.notFound().build());
    }
    
    @GetMapping("/center/{centerId}")
    public ResponseEntity<List<Student>> getStudentsByCenter(@PathVariable UUID centerId) {
        authz.assertStaffOrCenter(centerId);
        return ResponseEntity.ok(studentService.findByCenterId(centerId));
    }
    
    @GetMapping("/parent/{parentId}")
    public ResponseEntity<List<Student>> getStudentsByParent(@PathVariable UUID parentId) {
        authz.assertSelfOrStaffParent(parentId);
        // Includes children linked through student_parents, not just students.parent_id.
        return ResponseEntity.ok(studentRepository.findChildrenOfParent(parentId));
    }
    
    @GetMapping("/search")
    public ResponseEntity<List<Student>> searchStudents(
            @RequestParam String q,
            @RequestParam(required = false) UUID centerId) {
        authz.assertStaff();
        if (centerId != null) {
            authz.assertStaffOrCenter(centerId);
            return ResponseEntity.ok(studentService.searchInCenter(q, centerId));
        }
        return ResponseEntity.ok(studentService.search(q));
    }
    
    @GetMapping("/center/{centerId}/count")
    public ResponseEntity<Long> countStudentsByCenter(@PathVariable UUID centerId) {
        authz.assertStaffOrCenter(centerId);
        return ResponseEntity.ok(studentService.countByCenterId(centerId));
    }
    
    @PostMapping
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','ACADEMIC_MANAGER')")
    public ResponseEntity<Student> createStudent(@Valid @RequestBody Student student) {
        return ResponseEntity.ok(studentService.create(student));
    }
    
    @PostMapping("/bulk")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','ACADEMIC_MANAGER')")
    public ResponseEntity<List<Student>> createStudentsBulk(@Valid @RequestBody List<Student> students) {
        List<Student> savedStudents = studentService.createBulk(students);
        return ResponseEntity.ok(savedStudents);
    }
    
    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','ACADEMIC_MANAGER')")
    public ResponseEntity<Student> updateStudent(@PathVariable UUID id, @Valid @RequestBody Student studentDetails) {
        Student existing = studentService.findById(id).orElse(null);
        if (existing == null) return ResponseEntity.notFound().build();
        // Centre-scoped managers may only touch students in their centre, and may not move a
        // student out to a centre they don't control.
        authz.assertCanAccessCenter(existing.getCenterId());
        if (studentDetails.getCenterId() != null) authz.assertCanAccessCenter(studentDetails.getCenterId());
        return studentService.update(id, studentDetails)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER')")
    public ResponseEntity<Void> deleteStudent(@PathVariable UUID id) {
        Student existing = studentService.findById(id).orElse(null);
        if (existing == null) return ResponseEntity.notFound().build();
        authz.assertCanAccessCenter(existing.getCenterId());
        if (studentService.delete(id)) {
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.notFound().build();
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','ACADEMIC_MANAGER')")
    public ResponseEntity<Student> updateStudentStatus(@PathVariable UUID id, @RequestParam String status) {
        Student existing = studentService.findById(id).orElse(null);
        if (existing == null) return ResponseEntity.notFound().build();
        authz.assertCanAccessCenter(existing.getCenterId());
        return studentService.updateStatus(id, status)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }
    
    /**
     * Student detail sub-resources - used by the student profile page
     */
    @GetMapping("/{id}/attendance-stats")
    public ResponseEntity<Map<String, Object>> getStudentAttendanceStats(
            @PathVariable UUID id,
            @RequestParam(required = false, defaultValue = "30d") String period) {
        authz.assertCanViewStudent(id);
        if (studentService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Map<String, Object> stats = new HashMap<>();
        stats.put("studentId", id);
        stats.put("period", period);
        stats.put("totalDays", 0);
        stats.put("presentDays", 0);
        stats.put("absentDays", 0);
        stats.put("lateDays", 0);
        stats.put("attendanceRate", 0);
        return ResponseEntity.ok(stats);
    }
    
    @GetMapping("/{id}/class-history")
    public ResponseEntity<List<Map<String, Object>>> getStudentClassHistory(@PathVariable UUID id) {
        authz.assertCanViewStudent(id);
        if (studentService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        List<Enrollment> enrollments = enrollmentRepository.findByStudentId(id);
        List<Map<String, Object>> history = enrollments.stream().map(enrollment -> {
            Map<String, Object> entry = new HashMap<>();
            entry.put("id", enrollment.getId());
            entry.put("classId", enrollment.getClassId());
            entry.put("enrollmentDate", enrollment.getEnrollmentDate());
            entry.put("startDate", enrollment.getStartDate());
            entry.put("endDate", enrollment.getEndDate());
            entry.put("status", enrollment.getStatus());
            if (enrollment.getClassId() != null) {
                classRepository.findById(enrollment.getClassId()).ifPresent(cls -> {
                    entry.put("className", cls.getName());
                    entry.put("classCode", cls.getName());
                    entry.put("teacherId", cls.getTeacherId());
                    entry.put("room", cls.getRoom());
                });
            }
            return entry;
        }).collect(Collectors.toList());
        return ResponseEntity.ok(history);
    }
    
    @GetMapping("/{id}/payments")
    public ResponseEntity<List<Map<String, Object>>> getStudentPayments(@PathVariable UUID id) {
        authz.assertCanViewStudent(id);
        if (studentService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(Collections.emptyList());
    }
    
    @GetMapping("/{id}/files")
    public ResponseEntity<List<Map<String, Object>>> getStudentFiles(@PathVariable UUID id) {
        authz.assertCanViewStudent(id);
        if (studentService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(Collections.emptyList());
    }
    
    @GetMapping("/{id}/referrals")
    public ResponseEntity<List<Map<String, Object>>> getStudentReferrals(@PathVariable UUID id) {
        authz.assertCanViewStudent(id);
        if (studentService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(Collections.emptyList());
    }

    @GetMapping("/{id}/enrollments")
    public ResponseEntity<List<Enrollment>> getStudentEnrollments(@PathVariable UUID id) {
        authz.assertCanViewStudent(id);
        if (studentService.findById(id).isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(enrollmentRepository.findByStudentId(id));
    }
}

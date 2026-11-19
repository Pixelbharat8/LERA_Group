package com.lera.academy_service.controller;

import com.lera.academy_service.entity.ClassEntity;
import com.lera.academy_service.entity.Enrollment;
import com.lera.academy_service.entity.Exam;
import com.lera.academy_service.repository.ClassRepository;
import com.lera.academy_service.repository.EnrollmentRepository;
import com.lera.academy_service.repository.ExamRepository;
import com.lera.academy_service.repository.ExamResultRepository;
import com.lera.academy_service.entity.ExamResult;
import com.lera.academy_service.security.AcademyAuthorizationService;
import com.lera.academy_service.security.AcademyRoles;
import com.lera.academy_service.security.CurrentUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/exams")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class ExamController {

    private final ExamRepository examRepository;
    private final ClassRepository classRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final ExamResultRepository examResultRepository;
    private final AcademyAuthorizationService authz;

    @GetMapping
    public ResponseEntity<List<Exam>> getAllExams(
            @RequestParam(required = false) UUID classId,
            @RequestParam(required = false) UUID studentId,
            @RequestParam(required = false) UUID centerId,
            Pageable pageable) {
        if (classId != null) {
            authz.assertCanViewClassRoster(classId);
            return ResponseEntity.ok(examRepository.findByClassId(classId));
        }
        if (studentId != null) {
            authz.assertCanViewStudent(studentId);
            return ResponseEntity.ok(examsForStudentEnrollments(studentId));
        }
        if (centerId != null) {
            authz.assertStaff();
            UUID effCenter = authz.effectiveListCenterId(centerId);
            return ResponseEntity.ok(examsForCenter(effCenter));
        }
        if (!CurrentUser.isStaff()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "classId or studentId is required");
        }
        // No explicit scope: org-wide staff see everything; center-bound staff default to
        // their own centre — matching /api/classes and /api/teachers, whose list endpoints
        // fall back to effectiveListCenterId() rather than 403'ing a centre-scoped manager.
        if (authz.isOrgWide()) {
            return ResponseEntity.ok(examRepository.findAll(pageable).getContent());
        }
        UUID effCenter = authz.effectiveListCenterId(null);
        return ResponseEntity.ok(examsForCenter(effCenter));
    }

    @GetMapping("/{id}")
    public ResponseEntity<Exam> getExamById(@PathVariable UUID id) {
        return examRepository.findById(id)
                .map(exam -> {
                    if (exam.getClassId() != null) {
                        authz.assertCanViewClassRoster(exam.getClassId());
                    } else if (!CurrentUser.isStaff()) {
                        throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                    }
                    return ResponseEntity.ok(exam);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/class/{classId}")
    public ResponseEntity<List<Exam>> getExamsByClass(@PathVariable UUID classId) {
        authz.assertCanViewClassRoster(classId);
        return ResponseEntity.ok(examRepository.findByClassId(classId));
    }

    @GetMapping("/type/{examTypeId}")
    public ResponseEntity<List<Exam>> getExamsByType(@PathVariable UUID examTypeId) {
        authz.assertStaff();
        return ResponseEntity.ok(examRepository.findByExamTypeId(examTypeId));
    }

    @PostMapping
    @PreAuthorize(AcademyRoles.STAFF)
    public ResponseEntity<Exam> createExam(@Valid @RequestBody Exam exam) {
        if (exam.getClassId() != null) {
            authz.assertCanViewClassRoster(exam.getClassId());
        } else if (!authz.isOrgWide()) {
            // A centre-scoped list only finds exams through their class, so a classless exam
            // saved by centre staff would vanish from their own screen the moment it was created.
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST, "Select the class this exam is for");
        }
        return ResponseEntity.ok(examRepository.save(exam));
    }

    @PutMapping("/{id}")
    @PreAuthorize(AcademyRoles.STAFF)
    public ResponseEntity<Exam> updateExam(@PathVariable UUID id, @Valid @RequestBody Exam examDetails) {
        return examRepository.findById(id).map(exam -> {
            if (examDetails.getName() != null) exam.setName(examDetails.getName());
            if (examDetails.getExamDate() != null) exam.setExamDate(examDetails.getExamDate());
            if (examDetails.getMaxScore() != null) exam.setMaxScore(examDetails.getMaxScore());
            if (examDetails.getPassingScore() != null) exam.setPassingScore(examDetails.getPassingScore());
            if (examDetails.getDurationMinutes() != null) exam.setDurationMinutes(examDetails.getDurationMinutes());
            if (examDetails.getDescription() != null) exam.setDescription(examDetails.getDescription());
            return ResponseEntity.ok(examRepository.save(exam));
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize(AcademyRoles.STAFF)
    public ResponseEntity<Void> deleteExam(@PathVariable UUID id) {
        if (examRepository.existsById(id)) {
            examRepository.deleteById(id);
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.notFound().build();
    }

    private List<Exam> examsForCenter(UUID centerId) {
        if (centerId == null) {
            return List.of();
        }
        List<Exam> exams = new ArrayList<>();
        for (ClassEntity clazz : classRepository.findByCenterId(centerId)) {
            exams.addAll(examRepository.findByClassId(clazz.getId()));
        }
        return exams;
    }

    private List<Exam> examsForStudentEnrollments(UUID studentId) {
        Set<UUID> classIds = new HashSet<>();
        for (Enrollment e : enrollmentRepository.findByStudentId(studentId)) {
            if (e.getClassId() != null
                    && ("ACTIVE".equalsIgnoreCase(e.getStatus())
                            || "ENROLLED".equalsIgnoreCase(e.getStatus()))) {
                classIds.add(e.getClassId());
            }
        }
        Map<UUID, Exam> exams = new LinkedHashMap<>();
        for (UUID classId : classIds) {
            for (Exam exam : examRepository.findByClassId(classId)) {
                exams.put(exam.getId(), exam);
            }
        }
        // Plus every exam this student already has a RESULT for. Once a class is finished (or the
        // student left it) its enrolment is no longer ACTIVE, so those exams dropped out of this
        // list and the grades pages could not show the type or class of a result the student
        // holds. Only exams the student actually sat are added — not the rest of a past class.
        Set<UUID> sat = new HashSet<>();
        for (ExamResult r : examResultRepository.findByStudentId(studentId)) {
            if (r.getExamId() != null && !exams.containsKey(r.getExamId())) {
                sat.add(r.getExamId());
            }
        }
        if (!sat.isEmpty()) {
            for (Exam exam : examRepository.findAllById(sat)) {
                exams.put(exam.getId(), exam);
            }
        }
        return new ArrayList<>(exams.values());
    }
}

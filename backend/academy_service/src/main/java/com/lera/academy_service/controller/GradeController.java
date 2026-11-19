package com.lera.academy_service.controller;

import com.lera.academy_service.entity.Enrollment;
import com.lera.academy_service.entity.Exam;
import com.lera.academy_service.entity.ExamResult;
import com.lera.academy_service.entity.Student;
import com.lera.academy_service.repository.EnrollmentRepository;
import com.lera.academy_service.repository.ExamRepository;
import com.lera.academy_service.repository.ExamResultRepository;
import com.lera.academy_service.repository.StudentParentRepository;
import com.lera.academy_service.repository.StudentRepository;
import com.lera.academy_service.security.AcademyAuthorizationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * GradeController - provides grades data for student/parent dashboards
 * Maps exam results to a simplified grade format
 */
@RestController
@RequestMapping("/api/grades")
@RequiredArgsConstructor
@PreAuthorize("isAuthenticated()")
public class GradeController {

    private final ExamResultRepository examResultRepository;
    private final ExamRepository examRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final StudentRepository studentRepository;
    private final StudentParentRepository studentParentRepository;
    private final AcademyAuthorizationService authz;
    private final com.lera.academy_service.client.NotificationClient notificationClient;

    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> getGrades(
            @RequestParam(required = false) UUID studentId,
            @RequestParam(required = false) UUID classId,
            @RequestParam(required = false) String subject,
            org.springframework.data.domain.Pageable pageable) {

        List<ExamResult> results;
        if (studentId != null) {
            authz.assertCanViewStudent(studentId);
            results = examResultRepository.findByStudentId(studentId);
        } else if (classId != null) {
            // classId used to be applied in memory AFTER loading every exam result in the
            // system. It is a database filter now: the class's exams, then their results.
            authz.assertCanViewClassRoster(classId);
            List<UUID> examIds = examRepository.findByClassId(classId).stream()
                    .map(Exam::getId).filter(Objects::nonNull).toList();
            results = examIds.isEmpty() ? List.of() : examResultRepository.findByExamIdIn(examIds);
        } else {
            if (!authz.isOrgWide()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "studentId is required unless you have an org-wide role");
            }
            // Bounded. This was findAll() — every exam result in the system, unpaginated, on a
            // request with no filter at all. No caller in the frontend takes this branch; they
            // all pass studentId. A direct API client gets a page instead of the table.
            results = examResultRepository.findAll(pageable).getContent();
        }

        return ResponseEntity.ok(mapGrades(results, classId, subject));
    }

    @GetMapping("/student/{studentId}")
    public ResponseEntity<List<Map<String, Object>>> getGradesByStudent(@PathVariable UUID studentId) {
        // studentId is always present here, so the pageable is never consulted.
        return getGrades(studentId, null, null, org.springframework.data.domain.Pageable.unpaged());
    }

    @GetMapping("/summary")
    public ResponseEntity<Map<String, Object>> getGradeSummary(
            @RequestParam(required = false) UUID studentId) {
        List<ExamResult> results;
        if (studentId != null) {
            authz.assertCanViewStudent(studentId);
            results = examResultRepository.findByStudentId(studentId);
        } else {
            if (!authz.isOrgWide()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "studentId is required unless you have an org-wide role");
            }
            results = examResultRepository.findAll();
        }

        Map<String, Object> summary = new HashMap<>();
        int totalGrades = results.size();
        int passed = (int) results.stream().filter(r -> Boolean.TRUE.equals(r.getPassed())).count();
        double avgPercentage = results.stream()
                .filter(r -> r.getPercentage() != null)
                .mapToDouble(r -> r.getPercentage().doubleValue())
                .average()
                .orElse(0);

        summary.put("totalGrades", totalGrades);
        summary.put("passed", passed);
        summary.put("failed", totalGrades - passed);
        summary.put("passRate", totalGrades > 0 ? (passed * 100.0 / totalGrades) : 0);
        summary.put("averagePercentage", avgPercentage);
        return ResponseEntity.ok(summary);
    }

    /** Gradebook grid for one assessment: the exam's class roster × each student's current result. */
    @GetMapping("/gradebook")
    public ResponseEntity<Map<String, Object>> gradebook(@RequestParam UUID examId) {
        authz.assertStaff();
        Exam exam = examRepository.findById(examId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Exam not found"));
        // A TEACHER may only view/grade classes they teach; managers, only their centre.
        authz.assertCanViewClassRoster(exam.getClassId());
        UUID classId = exam.getClassId();
        Set<UUID> studentIds = (classId == null ? List.<Enrollment>of() : enrollmentRepository.findByClassId(classId))
                .stream().filter(e -> !"WITHDRAWN".equalsIgnoreCase(e.getStatus()) && !"DROPPED".equalsIgnoreCase(e.getStatus()))
                .map(Enrollment::getStudentId).filter(Objects::nonNull).collect(Collectors.toCollection(LinkedHashSet::new));
        Map<UUID, ExamResult> existing = examResultRepository.findByExamId(examId).stream()
                .collect(Collectors.toMap(ExamResult::getStudentId, r -> r, (a, b) -> a));
        Map<UUID, String> names = studentRepository.findAllById(studentIds).stream()
                .collect(Collectors.toMap(Student::getId, Student::getFullname, (a, b) -> a));
        List<Map<String, Object>> rows = studentIds.stream().map(sid -> {
            ExamResult r = existing.get(sid);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("studentId", sid);
            m.put("studentName", names.getOrDefault(sid, "—"));
            m.put("score", r != null ? r.getScore() : null);
            m.put("percentage", r != null ? r.getPercentage() : null);
            m.put("grade", r != null ? r.getGrade() : null);
            m.put("passed", r != null ? r.getPassed() : null);
            return m;
        }).collect(Collectors.toList());
        Map<String, Object> examInfo = new LinkedHashMap<>();
        examInfo.put("id", examId);
        examInfo.put("name", exam.getName());
        examInfo.put("classId", classId);
        examInfo.put("maxScore", exam.getMaxScore());
        examInfo.put("passingScore", exam.getPassingScore());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("exam", examInfo);
        out.put("rows", rows);
        return ResponseEntity.ok(out);
    }

    /** Bulk save/upsert results for one assessment in a single transaction. */
    @PostMapping("/bulk")
    @Transactional
    @SuppressWarnings("unchecked")
    public ResponseEntity<Map<String, Object>> bulkSave(@RequestBody Map<String, Object> body) {
        authz.assertStaff();
        if (body.get("examId") == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "examId required");
        UUID examId;
        try { examId = UUID.fromString(body.get("examId").toString()); }
        catch (IllegalArgumentException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid examId"); }
        Exam exam = examRepository.findById(examId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Exam not found"));
        // A TEACHER may only grade a class they teach; managers, only their centre.
        authz.assertCanViewClassRoster(exam.getClassId());
        BigDecimal maxScore = exam.getMaxScore() != null && exam.getMaxScore().signum() > 0 ? exam.getMaxScore() : new BigDecimal("100");
        BigDecimal passing = exam.getPassingScore();
        List<Map<String, Object>> grades = (List<Map<String, Object>>) body.getOrDefault("grades", List.of());
        int saved = 0;
        java.util.Set<UUID> gradedStudentIds = new java.util.HashSet<>();
        for (Map<String, Object> g : grades) {
            if (g.get("studentId") == null || g.get("score") == null || g.get("score").toString().isBlank()) continue;
            UUID sid;
            BigDecimal score;
            try { sid = UUID.fromString(g.get("studentId").toString()); score = new BigDecimal(g.get("score").toString()); }
            catch (Exception e) { continue; }
            ExamResult r = examResultRepository.findByExamIdAndStudentId(examId, sid).orElseGet(() -> {
                ExamResult n = new ExamResult();
                n.setExamId(examId);
                n.setStudentId(sid);
                return n;
            });
            r.setScore(score);
            BigDecimal pct = score.multiply(BigDecimal.valueOf(100)).divide(maxScore, 1, RoundingMode.HALF_UP);
            r.setPercentage(pct);
            r.setPassed(passing != null ? score.compareTo(passing) >= 0 : pct.compareTo(BigDecimal.valueOf(50)) >= 0);
            r.setGrade(letterGrade(pct));
            r.setGradedAt(LocalDateTime.now());
            // Same as a result saved through /api/exam-results: it is GRADED, out of the exam's
            // max score, by the logged-in user. Without these the gradebook's rows had a null
            // status (missing from "Graded" counts) and no grader name.
            r.setStatus("GRADED");
            if (exam.getMaxScore() != null && exam.getMaxScore().signum() > 0) {
                r.setMaxScore(exam.getMaxScore());
            }
            com.lera.academy_service.security.CurrentUser.id().ifPresent(r::setGradedBy);
            examResultRepository.save(r);
            saved++;
            gradedStudentIds.add(sid);
        }
        // Notify parents that grades were posted (skips students with no linked parent).
        //
        // Resolve through student_parents FIRST. That link table is what the admin "Link a child"
        // UI writes and what payment_service reads; students.parent_id is the older single-parent
        // column and is null for anyone linked through the UI. Reading only the column meant a
        // parent could receive payment receipts for a child whose exam results they never heard
        // about — and a second parent on the same child was never notified at all.
        String examName = exam.getName() != null ? exam.getName() : "an assessment";
        Map<UUID, List<UUID>> parentsByStudent = new java.util.HashMap<>();
        for (var link : studentParentRepository.findByStudentIdIn(gradedStudentIds)) {
            if (link.getParentId() != null) {
                parentsByStudent.computeIfAbsent(link.getStudentId(), k -> new java.util.ArrayList<>())
                        .add(link.getParentId());
            }
        }
        for (Student st : studentRepository.findAllById(gradedStudentIds)) {
            List<UUID> parents = new java.util.ArrayList<>(
                    parentsByStudent.getOrDefault(st.getId(), List.of()));
            if (st.getParentId() != null && !parents.contains(st.getParentId())) {
                parents.add(st.getParentId());
            }
            for (UUID parentId : parents) {
                try {
                    notificationClient.notifyExamResults(parentId, st.getFullname(), examName, examId);
                } catch (Exception ignored) { /* non-blocking */ }
            }
        }
        return ResponseEntity.ok(Map.of("saved", saved));
    }

    private static String letterGrade(BigDecimal pct) {
        double p = pct.doubleValue();
        if (p >= 90) return "A";
        if (p >= 80) return "B";
        if (p >= 70) return "C";
        if (p >= 60) return "D";
        return "F";
    }

    private List<Map<String, Object>> mapGrades(
            List<ExamResult> results, UUID classId, String subject) {
        // One lookup for every exam referenced, instead of one per grade row. A student's
        // history of 50 results cost 50 queries here; for an org-wide caller, where `results`
        // is every exam result in the system, it cost one per row over an unbounded list.
        java.util.Set<UUID> examIds = results.stream()
                .map(ExamResult::getExamId).filter(java.util.Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        Map<UUID, Exam> examsById = examIds.isEmpty() ? Map.of()
                : examRepository.findAllById(examIds).stream()
                    .collect(java.util.stream.Collectors.toMap(Exam::getId, e -> e, (a, b) -> a));

        List<Map<String, Object>> grades = new ArrayList<>();
        for (ExamResult result : results) {
            String subjectName = "General";
            String type = "Assessment";
            BigDecimal maxScore = new BigDecimal("100");

            if (result.getExamId() != null) {
                Optional<Exam> exam = Optional.ofNullable(examsById.get(result.getExamId()));
                if (exam.isPresent()) {
                    Exam e = exam.get();
                    if (e.getName() != null) {
                        subjectName = e.getName();
                    }
                    if (e.getDescription() != null && !e.getDescription().isEmpty()) {
                        type = e.getDescription();
                    }
                    if (e.getMaxScore() != null) {
                        maxScore = e.getMaxScore();
                    }
                    if (classId != null && e.getClassId() != null && !classId.equals(e.getClassId())) {
                        continue;
                    }
                }
            }
            if (subject != null && !subject.equalsIgnoreCase(subjectName)) {
                continue;
            }

            Map<String, Object> grade = new HashMap<>();
            grade.put("id", result.getId());
            grade.put("studentId", result.getStudentId());
            grade.put("subject", subjectName);
            grade.put("courseName", subjectName);
            grade.put("score", result.getScore() != null ? result.getScore() : BigDecimal.ZERO);
            grade.put("maxScore", maxScore);
            grade.put("percentage", result.getPercentage() != null ? result.getPercentage() : BigDecimal.ZERO);
            grade.put("grade", result.getGrade() != null ? result.getGrade() : "");
            grade.put("type", type);
            grade.put("assessmentType", type);
            grade.put("date", result.getCreatedAt() != null ? result.getCreatedAt().toString() : null);
            grade.put("gradedDate", result.getGradedAt() != null ? result.getGradedAt().toString() : null);
            grade.put("feedback", result.getFeedback());
            grade.put("isPassed", result.getPassed());
            grades.add(grade);
        }
        return grades;
    }
}

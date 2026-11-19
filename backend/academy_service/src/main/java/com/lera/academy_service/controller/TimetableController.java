package com.lera.academy_service.controller;

import com.lera.academy_service.entity.ClassEntity;
import com.lera.academy_service.entity.Enrollment;
import com.lera.academy_service.entity.Student;
import com.lera.academy_service.entity.Teacher;
import com.lera.academy_service.repository.ClassRepository;
import com.lera.academy_service.repository.EnrollmentRepository;
import com.lera.academy_service.repository.StudentRepository;
import com.lera.academy_service.repository.TeacherRepository;
import com.lera.academy_service.security.AcademyRoles;
import com.lera.academy_service.security.AuthUser;
import com.lera.academy_service.security.CurrentUser;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * Timetable — now derived from real {@link ClassEntity} schedule data (was a fabricated stub).
 * Each class' scheduleDays/scheduleTime build the weekly entries.
 */
@RestController
@RequestMapping("/api/timetable")
@PreAuthorize(AcademyRoles.STAFF)
public class TimetableController {

    private final ClassRepository classRepository;
    private final com.lera.academy_service.security.AcademyAuthorizationService authz;
    private final JdbcTemplate jdbcTemplate;
    private final TeacherRepository teacherRepository;
    private final StudentRepository studentRepository;
    private final EnrollmentRepository enrollmentRepository;

    /** The caller's own timetable is theirs to read whatever their role; it is scoped from the token. */
    private static final String ANY_SIGNED_IN_ROLE =
            "hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','CENTER_ADMIN','ACADEMIC_MANAGER',"
                    + "'TEACHER','TEACHING_ASSISTANT','TA','STAFF','STUDENT','PARENT')";

    public TimetableController(ClassRepository classRepository,
                              com.lera.academy_service.security.AcademyAuthorizationService authz,
                              JdbcTemplate jdbcTemplate,
                              TeacherRepository teacherRepository,
                              StudentRepository studentRepository,
                              EnrollmentRepository enrollmentRepository) {
        this.classRepository = classRepository;
        this.authz = authz;
        this.jdbcTemplate = jdbcTemplate;
        this.teacherRepository = teacherRepository;
        this.studentRepository = studentRepository;
        this.enrollmentRepository = enrollmentRepository;
    }

    /**
     * Classes store their days as the codes the class form writes: "MON,WED,FRI". The timetable
     * grid places each entry by a day INDEX (0 = Sunday ... 6 = Saturday) and compared that number
     * against this string, so nothing ever matched: the whole week rendered empty, along with
     * "today's classes" and the next-class banner. Send the index too.
     *
     * Matched on the first three letters, which are unambiguous for every day (a bare "T" or "S"
     * is not, so those are left unresolved rather than guessed).
     */
    private static Integer dayIndex(String day) {
        if (day == null) return null;
        String key = day.trim().toUpperCase();
        if (key.length() < 3) return null;
        return switch (key.substring(0, 3)) {
            case "SUN" -> 0;
            case "MON" -> 1;
            case "TUE" -> 2;
            case "WED" -> 3;
            case "THU" -> 4;
            case "FRI" -> 5;
            case "SAT" -> 6;
            default -> null;
        };
    }

    /** display_name for each class' teacher, in one query — the grid shows the teacher's name. */
    private Map<UUID, String> teacherNames(List<ClassEntity> classes) {
        List<UUID> ids = classes.stream().map(ClassEntity::getTeacherId)
                .filter(Objects::nonNull).distinct().toList();
        Map<UUID, String> names = new HashMap<>();
        if (ids.isEmpty()) return names;
        String ph = String.join(",", Collections.nCopies(ids.size(), "?"));
        jdbcTemplate.query("SELECT id, display_name FROM teachers WHERE id IN (" + ph + ")",
                (java.sql.ResultSet rs) -> {
                    names.put(rs.getObject("id", UUID.class), rs.getString("display_name"));
                }, ids.toArray());
        return names;
    }

    private List<Map<String, Object>> entriesFor(List<ClassEntity> classes) {
        List<Map<String, Object>> entries = new ArrayList<>();
        Map<UUID, String> teachers = teacherNames(classes);
        for (ClassEntity c : classes) {
            String days = c.getScheduleDays();
            List<String> dayList = (days == null || days.isBlank())
                    ? Collections.singletonList(null)
                    : Arrays.stream(days.split("[,;/]")).map(String::trim).filter(s -> !s.isEmpty()).toList();
            for (String day : dayList) {
                Map<String, Object> e = new LinkedHashMap<>();
                e.put("id", c.getId() + (day != null ? "-" + day : ""));
                e.put("classId", c.getId());
                e.put("className", c.getName());
                e.put("subject", c.getName());
                e.put("teacherId", c.getTeacherId());
                e.put("teacherName", teachers.get(c.getTeacherId()));
                e.put("room", c.getRoom());
                e.put("roomNumber", c.getRoom());
                e.put("dayOfWeek", day);
                e.put("day", day);
                e.put("dayIndex", dayIndex(day));
                e.put("startTime", c.getScheduleTimeStart() != null ? c.getScheduleTimeStart().toString() : null);
                e.put("endTime", c.getScheduleTimeEnd() != null ? c.getScheduleTimeEnd().toString() : null);
                entries.add(e);
            }
        }
        return entries;
    }

    private List<ClassEntity> resolve(UUID teacherId, UUID centerId) {
        UUID eff = authz.effectiveListCenterId(centerId);   // throws 403 on cross-centre request
        if (teacherId != null) return classRepository.findByTeacherId(teacherId);
        if (eff != null) return classRepository.findByCenterIdAndStatus(eff, "OPEN");
        return classRepository.findByStatus("OPEN");
    }

    /** A class that has been cancelled or has finished is not on anyone's timetable. */
    private static boolean isRunning(ClassEntity c) {
        String status = c.getStatus();
        return status == null
                || !(status.equalsIgnoreCase("CANCELLED") || status.equalsIgnoreCase("COMPLETED"));
    }

    /** Classes the given students are actively enrolled in. */
    private List<ClassEntity> classesOfStudents(Collection<UUID> studentIds) {
        Set<UUID> classIds = new LinkedHashSet<>();
        for (UUID studentId : studentIds) {
            for (Enrollment e : enrollmentRepository.findByStudentIdAndStatus(studentId, "ACTIVE")) {
                if (e.getClassId() != null) classIds.add(e.getClassId());
            }
        }
        if (classIds.isEmpty()) return List.of();
        return classRepository.findAllById(classIds).stream().filter(TimetableController::isRunning).toList();
    }

    /** Classes a teacher leads or assists. teachers.id, not the user id. */
    private List<ClassEntity> classesOfTeacher(UUID teacherEntityId) {
        Map<UUID, ClassEntity> byId = new LinkedHashMap<>();
        for (ClassEntity c : classRepository.findByTeacherId(teacherEntityId)) byId.put(c.getId(), c);
        for (ClassEntity c : classRepository.findByAssistantTeacherId(teacherEntityId)) byId.putIfAbsent(c.getId(), c);
        return byId.values().stream().filter(TimetableController::isRunning).toList();
    }

    /**
     * "My schedule" used to ignore who was asking and return every OPEN class in the organisation.
     * The answer now depends on the signed-in user, read from the token:
     * a student gets the classes they are enrolled in, a parent their children's, a teacher or
     * assistant the classes they teach, centre staff their centre and org-wide roles everything
     * (optionally narrowed by teacherId / studentId / centerId).
     *
     * The request parameters only ever narrow what a caller may already see; a student, parent or
     * teacher cannot use them to read somebody else's timetable.
     */
    private List<ClassEntity> scheduleForCaller(UUID teacherId, UUID studentId, UUID centerId) {
        AuthUser me = CurrentUser.get().orElse(null);
        if (me == null || me.getUserId() == null || me.getRoleName() == null) return List.of();
        String role = me.getRoleName().toUpperCase();

        if (role.equals("STUDENT")) {
            return studentRepository.findByUserId(me.getUserId())
                    .map(s -> classesOfStudents(List.of(s.getId())))
                    .orElse(List.of());
        }
        if (role.equals("PARENT")) {
            List<UUID> children = studentRepository.findChildrenOfParent(me.getUserId()).stream()
                    .map(Student::getId).toList();
            if (studentId != null) {
                if (!children.contains(studentId)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not your child's timetable");
                }
                return classesOfStudents(List.of(studentId));
            }
            return classesOfStudents(children);
        }
        if (role.equals("TEACHER") || role.equals("TEACHING_ASSISTANT") || role.equals("TA")) {
            return teacherRepository.findByUserId(me.getUserId())
                    .map(Teacher::getId)
                    .map(this::classesOfTeacher)
                    .orElse(List.of());
        }

        // Managers and administrators have no timetable of their own: they get the classes they
        // oversee — their centre's, or for org-wide roles every centre's.
        UUID eff = authz.effectiveListCenterId(centerId);   // throws 403 on a cross-centre request
        List<ClassEntity> classes;
        if (studentId != null) {
            authz.assertCanViewStudent(studentId);
            classes = classesOfStudents(List.of(studentId));
        } else if (teacherId != null) {
            classes = classesOfTeacher(teacherId);
        } else if (eff != null) {
            return classRepository.findByCenterIdAndStatus(eff, "OPEN");
        } else {
            return classRepository.findByStatus("OPEN");
        }
        if (eff == null) return classes;
        return classes.stream().filter(c -> eff.equals(c.getCenterId())).toList();
    }

    @GetMapping("/my-schedule")
    @PreAuthorize(ANY_SIGNED_IN_ROLE)
    public ResponseEntity<List<Map<String, Object>>> getMySchedule(
            @RequestParam(required = false) UUID teacherId,
            @RequestParam(required = false) UUID studentId,
            @RequestParam(required = false) UUID centerId) {
        return ResponseEntity.ok(entriesFor(scheduleForCaller(teacherId, studentId, centerId)));
    }

    @GetMapping("/weekly")
    public ResponseEntity<Map<String, List<Map<String, Object>>>> getWeeklyTimetable(
            @RequestParam(required = false) UUID centerId) {
        Map<String, List<Map<String, Object>>> weekly = new LinkedHashMap<>();
        for (String d : List.of("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")) {
            weekly.put(d, new ArrayList<>());
        }
        for (Map<String, Object> e : entriesFor(resolve(null, centerId))) {
            Object day = e.get("dayOfWeek");
            if (day == null) continue;
            for (String key : weekly.keySet()) {
                if (key.equalsIgnoreCase(day.toString()) || key.toLowerCase().startsWith(day.toString().toLowerCase())) {
                    weekly.get(key).add(e);
                    break;
                }
            }
        }
        return ResponseEntity.ok(weekly);
    }

    @GetMapping("/class/{classId}")
    public ResponseEntity<List<Map<String, Object>>> getClassTimetable(@PathVariable UUID classId) {
        return ResponseEntity.ok(classRepository.findById(classId)
                .map(c -> entriesFor(List.of(c))).orElse(Collections.emptyList()));
    }

    @GetMapping("/teacher/{teacherId}")
    public ResponseEntity<List<Map<String, Object>>> getTeacherTimetable(@PathVariable UUID teacherId) {
        return ResponseEntity.ok(entriesFor(classRepository.findByTeacherId(teacherId)));
    }
}

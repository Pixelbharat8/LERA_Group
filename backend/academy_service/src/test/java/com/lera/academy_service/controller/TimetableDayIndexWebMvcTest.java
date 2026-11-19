package com.lera.academy_service.controller;

import com.lera.academy_service.entity.ClassEntity;
import com.lera.academy_service.model.GlobalExceptionHandler;
import com.lera.academy_service.entity.Enrollment;
import com.lera.academy_service.entity.Student;
import com.lera.academy_service.entity.Teacher;
import com.lera.academy_service.repository.ClassRepository;
import com.lera.academy_service.repository.EnrollmentRepository;
import com.lera.academy_service.repository.StudentRepository;
import com.lera.academy_service.repository.TeacherRepository;
import com.lera.academy_service.security.AuthUser;
import com.lera.academy_service.testsupport.WebMvcMethodSecurityTestConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.time.LocalTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A class stores its days as the codes the class form writes: "MON,WED,FRI". The timetable grid
 * places each entry by a day INDEX (0 = Sunday ... 6 = Saturday) and compared that number against
 * the string, which never matched — so the entire week rendered empty, and so did "today's
 * classes" and the next-class banner, for a centre with a full schedule.
 */
@WebMvcTest(controllers = TimetableController.class)
@Import({ WebMvcMethodSecurityTestConfig.class, GlobalExceptionHandler.class })
class TimetableDayIndexWebMvcTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean private ClassRepository classRepository;
    @MockBean private com.lera.academy_service.security.AcademyAuthorizationService authz;
    @MockBean private TeacherRepository teacherRepository;
    @MockBean private StudentRepository studentRepository;
    @MockBean private EnrollmentRepository enrollmentRepository;

    private static final UUID USER_ID = UUID.randomUUID();

    /** The controller scopes by the token's user, so the principal has to be a real AuthUser. */
    private static RequestPostProcessor signedInAs(String role) {
        AuthUser user = AuthUser.builder().userId(USER_ID).roleName(role).email("someone@example.test").build();
        return authentication(new UsernamePasswordAuthenticationToken(
                user, null, List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }

    private ClassEntity scheduled(String days) {
        ClassEntity c = new ClassEntity();
        c.setId(UUID.randomUUID());
        c.setName("IELTS Foundation");
        c.setRoom("A201");
        c.setScheduleDays(days);
        c.setScheduleTimeStart(LocalTime.of(18, 0));
        c.setScheduleTimeEnd(LocalTime.of(19, 30));
        return c;
    }

    @Test
    void storedDayCodes_becomeTheIndexTheGridPlacesBy() throws Exception {
        when(authz.effectiveListCenterId(null)).thenReturn(null);
        when(classRepository.findByStatus("OPEN")).thenReturn(List.of(scheduled("MON,WED,FRI")));

        mockMvc.perform(get("/api/timetable/my-schedule").with(signedInAs("DIRECTOR")))
                .andExpect(status().isOk())
                // one entry per scheduled day, each carrying its index
                .andExpect(jsonPath("$[0].day").value("MON"))
                .andExpect(jsonPath("$[0].dayIndex").value(1))
                .andExpect(jsonPath("$[1].dayIndex").value(3))
                .andExpect(jsonPath("$[2].dayIndex").value(5))
                .andExpect(jsonPath("$[0].startTime").value("18:00"));
    }

    @Test
    void fullDayNames_resolveToo_andSundayIsZero() throws Exception {
        when(authz.effectiveListCenterId(null)).thenReturn(null);
        when(classRepository.findByStatus("OPEN")).thenReturn(List.of(scheduled("Sunday,Saturday")));

        mockMvc.perform(get("/api/timetable/my-schedule").with(signedInAs("DIRECTOR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].dayIndex").value(0))
                .andExpect(jsonPath("$[1].dayIndex").value(6));
    }

    @Test
    void anUnreadableDay_reportsNoIndexRatherThanGuessing() throws Exception {
        when(authz.effectiveListCenterId(null)).thenReturn(null);
        // a bare "T" could be Tuesday or Thursday; filing it under either would be a fabrication
        when(classRepository.findByStatus("OPEN")).thenReturn(List.of(scheduled("T")));

        mockMvc.perform(get("/api/timetable/my-schedule").with(signedInAs("DIRECTOR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].dayIndex").doesNotExist());
    }

    /**
     * "My schedule" used to hand every OPEN class in the organisation to whoever asked. A teacher
     * gets the classes they teach — found through teachers.id, which is not the user id.
     */
    @Test
    void aTeacher_getsOnlyTheClassesTheyTeach() throws Exception {
        Teacher teacher = new Teacher();
        teacher.setId(UUID.randomUUID());
        teacher.setUserId(USER_ID);
        when(teacherRepository.findByUserId(USER_ID)).thenReturn(Optional.of(teacher));
        ClassEntity mine = scheduled("TUE");
        when(classRepository.findByTeacherId(teacher.getId())).thenReturn(List.of(mine));
        when(classRepository.findByAssistantTeacherId(teacher.getId())).thenReturn(List.of());

        mockMvc.perform(get("/api/timetable/my-schedule").with(signedInAs("TEACHER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].classId").value(mine.getId().toString()));

        verify(classRepository, never()).findByStatus(any());
    }

    @Test
    void aStudent_getsTheirEnrolledClasses_andCannotAskForAnotherStudents() throws Exception {
        Student me = new Student();
        me.setId(UUID.randomUUID());
        me.setUserId(USER_ID);
        when(studentRepository.findByUserId(USER_ID)).thenReturn(Optional.of(me));
        ClassEntity enrolled = scheduled("SAT");
        Enrollment enrollment = new Enrollment();
        enrollment.setStudentId(me.getId());
        enrollment.setClassId(enrolled.getId());
        when(enrollmentRepository.findByStudentIdAndStatus(me.getId(), "ACTIVE")).thenReturn(List.of(enrollment));
        when(classRepository.findAllById(any())).thenReturn(List.of(enrolled));

        UUID someoneElse = UUID.randomUUID();
        mockMvc.perform(get("/api/timetable/my-schedule")
                        .param("studentId", someoneElse.toString())
                        .with(signedInAs("STUDENT")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].classId").value(enrolled.getId().toString()));

        verify(enrollmentRepository, never()).findByStudentIdAndStatus(someoneElse, "ACTIVE");
        verify(classRepository, never()).findByStatus(any());
    }

    @Test
    void aTeacherWithNoTeacherProfile_getsAnEmptyTimetable_notEveryClass() throws Exception {
        when(teacherRepository.findByUserId(USER_ID)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/timetable/my-schedule").with(signedInAs("TEACHER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        verify(classRepository, never()).findByStatus(any());
    }
}

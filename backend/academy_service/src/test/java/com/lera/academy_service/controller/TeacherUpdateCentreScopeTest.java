package com.lera.academy_service.controller;

import com.lera.academy_service.entity.Teacher;
import com.lera.academy_service.security.AcademyAuthorizationService;
import com.lera.academy_service.security.AuthUser;
import com.lera.academy_service.service.TeacherService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * PUT /api/teachers/{id} admits CENTER_MANAGER and ACADEMIC_MANAGER by role, and the edit includes
 * the hourly rate that feeds pay. These tests pin the centre boundary: a manager bound to one
 * centre cannot edit another centre's teacher, while their own centre and org-wide roles still can.
 * The authorisation service is the real one, so deleting the check in the controller fails here.
 */
class TeacherUpdateCentreScopeTest {

    private final UUID centreA = UUID.randomUUID();
    private final UUID centreB = UUID.randomUUID();
    private final UUID teacherId = UUID.randomUUID();

    private TeacherService teacherService;
    private TeacherController controller;

    @BeforeEach
    void setUp() {
        teacherService = mock(TeacherService.class);
        AcademyAuthorizationService authz = new AcademyAuthorizationService(null, null, null, null, null, null);
        controller = new TeacherController(teacherService, null, null, null, authz, null, null);

        Teacher inCentreB = new Teacher();
        inCentreB.setId(teacherId);
        inCentreB.setCenterId(centreB);
        when(teacherService.findById(teacherId)).thenReturn(Optional.of(inCentreB));
        when(teacherService.update(any(), any())).thenReturn(Optional.of(inCentreB));
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void centreManagerCannotEditAnotherCentresTeacher() {
        login("CENTER_MANAGER", centreA);

        assertThatThrownBy(() -> controller.updateTeacher(teacherId, new Teacher()))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode())
                        .isEqualTo(HttpStatus.FORBIDDEN));
        verify(teacherService, never()).update(any(), any());
    }

    @Test
    void academicManagerCannotEditAnotherCentresTeacher() {
        login("ACADEMIC_MANAGER", centreA);

        assertThatThrownBy(() -> controller.updateTeacher(teacherId, new Teacher()))
                .isInstanceOf(ResponseStatusException.class);
        verify(teacherService, never()).update(any(), any());
    }

    @Test
    void centreManagerCanEditTheirOwnCentresTeacher() {
        login("CENTER_MANAGER", centreB);

        assertThat(controller.updateTeacher(teacherId, new Teacher()).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        verify(teacherService).update(any(), any());
    }

    @Test
    void chairmanCanEditAnyCentresTeacher() {
        login("CHAIRMAN", null);

        assertThat(controller.updateTeacher(teacherId, new Teacher()).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        verify(teacherService).update(any(), any());
    }

    @Test
    void unknownTeacherIsNotFoundRatherThanForbidden() {
        login("CENTER_MANAGER", centreA);
        UUID missing = UUID.randomUUID();
        when(teacherService.findById(missing)).thenReturn(Optional.empty());

        assertThat(controller.updateTeacher(missing, new Teacher()).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void managerWithNoCentreInTokenCannotEditAnyTeacher() {
        login("CENTER_MANAGER", null);

        assertThatThrownBy(() -> controller.updateTeacher(teacherId, new Teacher()))
                .isInstanceOf(ResponseStatusException.class);
        verify(teacherService, never()).update(any(), any());
    }

    @Test
    void centreManagerCannotCreateATeacherInAnotherCentre() {
        login("CENTER_MANAGER", centreA);
        Teacher body = new Teacher();
        body.setCenterId(centreB);

        assertThatThrownBy(() -> controller.createTeacher(body))
                .isInstanceOf(ResponseStatusException.class);
        verify(teacherService, never()).create(any());
    }

    @Test
    void centreManagersNewTeacherLandsInTheirOwnCentreWhenNoneIsGiven() {
        login("CENTER_MANAGER", centreA);
        Teacher body = new Teacher();
        when(teacherService.create(any())).thenAnswer(inv -> inv.getArgument(0));

        Teacher created = controller.createTeacher(body).getBody();

        assertThat(created.getCenterId()).isEqualTo(centreA);
    }

    @Test
    void bulkCreateIsRefusedWholeWhenOneRowNamesAnotherCentre() {
        login("CENTER_MANAGER", centreA);
        Teacher own = new Teacher();
        own.setCenterId(centreA);
        Teacher other = new Teacher();
        other.setCenterId(centreB);

        assertThatThrownBy(() -> controller.createTeachersBulk(List.of(own, other)))
                .isInstanceOf(ResponseStatusException.class);
        verify(teacherService, never()).create(any());
    }

    @Test
    void chairmanCreatesInWhicheverCentreIsRequested() {
        login("CHAIRMAN", null);
        Teacher body = new Teacher();
        body.setCenterId(centreB);
        when(teacherService.create(any())).thenAnswer(inv -> inv.getArgument(0));

        assertThat(controller.createTeacher(body).getBody().getCenterId()).isEqualTo(centreB);
    }

    private static void login(String role, UUID centreId) {
        AuthUser u = AuthUser.builder()
                .userId(UUID.randomUUID()).centerId(centreId).roleName(role).email("t@t").build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(u, "n/a", List.of()));
    }
}

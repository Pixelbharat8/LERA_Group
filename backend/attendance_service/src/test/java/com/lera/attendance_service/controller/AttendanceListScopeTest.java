package com.lera.attendance_service.controller;

import com.lera.attendance_service.entity.AttendanceRecord;
import com.lera.attendance_service.security.AttendanceAuthorizationService;
import com.lera.attendance_service.security.AuthUser;
import com.lera.attendance_service.service.AttendanceService;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * GET /api/attendance?centerId= used to return a whole centre's attendance, with student names,
 * to ANY role that was not a centre manager — a parent, student or teacher could name any centre.
 * The real authorisation service is used so the rule under test is not stubbed away.
 */
class AttendanceListScopeTest {

    private static final UUID CENTER_A = UUID.fromString("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    private static final UUID CENTER_B = UUID.fromString("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");

    private final AttendanceService service = mock(AttendanceService.class);
    private final AttendanceController controller =
            new AttendanceController(service, new AttendanceAuthorizationService(), null, null);

    private static AuthUser user(String role, UUID centerId) {
        return AuthUser.builder().userId(UUID.randomUUID()).centerId(centerId).roleName(role).build();
    }

    private ResponseStatusException listCentre(AuthUser caller, UUID centerId) {
        return assertThrows(ResponseStatusException.class, () ->
                controller.getAllAttendance(null, centerId, null, null, null, null, null, Pageable.unpaged(), caller));
    }

    @Test
    void parentCannotListACentre() {
        assertEquals(HttpStatus.FORBIDDEN, listCentre(user("PARENT", null), CENTER_A).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, listCentre(user("PARENT", CENTER_A), CENTER_A).getStatusCode());
        verify(service, never()).getAttendanceByCenter(CENTER_A);
    }

    @Test
    void studentCannotListACentre() {
        assertEquals(HttpStatus.FORBIDDEN, listCentre(user("STUDENT", CENTER_A), CENTER_A).getStatusCode());
        verify(service, never()).getAttendanceByCenter(CENTER_A);
    }

    @Test
    void teacherCannotListAnotherCentre() {
        assertEquals(HttpStatus.FORBIDDEN, listCentre(user("TEACHER", CENTER_A), CENTER_B).getStatusCode());
        verify(service, never()).getAttendanceByCenter(CENTER_B);
    }

    @Test
    void teacherMayListOwnCentre() {
        when(service.getAttendanceByCenter(CENTER_A)).thenReturn(List.of());
        assertEquals(HttpStatus.OK, controller.getAllAttendance(
                null, CENTER_A, null, null, null, null, null, Pageable.unpaged(), user("TEACHER", CENTER_A))
                .getStatusCode());
    }

    @Test
    void chairmanMayListAnyCentre() {
        when(service.getAttendanceByCenter(CENTER_B)).thenReturn(List.of());
        assertEquals(HttpStatus.OK, controller.getAllAttendance(
                null, CENTER_B, null, null, null, null, null, Pageable.unpaged(), user("CHAIRMAN", null))
                .getStatusCode());
    }

    @Test
    void familiesCannotListAClassRoster() {
        UUID classId = UUID.randomUUID();
        when(service.getAttendanceByClass(classId)).thenReturn(List.<AttendanceRecord>of());
        for (String role : List.of("PARENT", "STUDENT")) {
            ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                    controller.getAllAttendance(null, null, null, classId, null, null, null,
                            Pageable.unpaged(), user(role, null)));
            assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        }
        verify(service, never()).getAttendanceByClass(classId);
    }
}

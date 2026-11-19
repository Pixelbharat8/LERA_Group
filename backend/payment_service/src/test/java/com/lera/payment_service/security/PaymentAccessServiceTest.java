package com.lera.payment_service.security;

import com.lera.payment_service.entity.Payment;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PaymentAccessServiceTest {

    @Mock
    private JdbcTemplate jdbcTemplate;

    private PaymentAccessService service;

    private final UUID parentUser = UUID.fromString("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    private final UUID studentEntity = UUID.fromString("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
    private final UUID centerA = UUID.fromString("cccccccc-cccc-cccc-cccc-cccccccccccc");

    @BeforeEach
    void setUp() {
        service = new PaymentAccessService(jdbcTemplate);
    }

    @Test
    void canViewPayment_parent_linked() {
        when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), eq(studentEntity), eq(parentUser)))
                .thenReturn(1L);
        AuthUser parent = AuthUser.builder().userId(parentUser).roleName("PARENT").build();
        Payment p = new Payment();
        p.setStudentId(studentEntity);
        p.setCenterId(centerA);
        assertTrue(service.canViewPayment(parent, p));
    }

    @Test
    void canViewStudentEntity_student_self() {
        UUID studentUser = UUID.fromString("dddddddd-dddd-dddd-dddd-dddddddddddd");
        when(jdbcTemplate.queryForObject(anyString(), eq(UUID.class), eq(studentUser)))
                .thenReturn(studentEntity);
        AuthUser student = AuthUser.builder().userId(studentUser).roleName("STUDENT").build();
        assertTrue(service.canViewStudentEntity(student, studentEntity));
    }

    @Test
    void canViewPayment_parent_notLinked() {
        when(jdbcTemplate.queryForObject(anyString(), eq(Long.class), eq(studentEntity), eq(parentUser)))
                .thenReturn(0L);
        AuthUser parent = AuthUser.builder().userId(parentUser).roleName("PARENT").build();
        Payment p = new Payment();
        p.setStudentId(studentEntity);
        assertFalse(service.canViewPayment(parent, p));
    }

    // --- A payment recorded with no student (the Record Payment form allows it) ---

    private Payment noStudentPayment(UUID center) {
        Payment p = new Payment();
        p.setCenterId(center);
        return p;
    }

    @Test
    void canViewPayment_noStudent_orgWideRolesStillManageIt() {
        for (String role : new String[] {"CHAIRMAN", "SUPER_ADMIN", "CEO", "DIRECTOR"}) {
            AuthUser u = AuthUser.builder().userId(UUID.randomUUID()).roleName(role).build();
            assertTrue(service.canViewPayment(u, noStudentPayment(centerA)), role);
            assertTrue(service.canViewPayment(u, noStudentPayment(null)), role + " / no centre");
        }
    }

    @Test
    void canViewPayment_noStudent_centreStaffOnlyForTheirOwnCentre() {
        UUID centerB = UUID.fromString("eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee");
        for (String role : new String[] {"CENTER_MANAGER", "ACCOUNTANT"}) {
            AuthUser u = AuthUser.builder().userId(UUID.randomUUID()).roleName(role).centerId(centerA).build();
            assertTrue(service.canViewPayment(u, noStudentPayment(centerA)), role);
            assertFalse(service.canViewPayment(u, noStudentPayment(centerB)), role + " / other centre");
            assertFalse(service.canViewPayment(u, noStudentPayment(null)), role + " / payment has no centre");
        }
    }

    @Test
    void canViewPayment_noStudent_neverVisibleToFamiliesOrOtherRoles() {
        for (String role : new String[] {"PARENT", "STUDENT", "TEACHER", "CENTER_ADMIN"}) {
            AuthUser u = AuthUser.builder().userId(UUID.randomUUID()).roleName(role).centerId(centerA).build();
            assertFalse(service.canViewPayment(u, noStudentPayment(centerA)), role);
        }
        // No lookup is attempted for a payment that has no student to look up.
        org.mockito.Mockito.verifyNoInteractions(jdbcTemplate);
    }
}

package com.lera.payment_service.controller;

import com.lera.payment_service.entity.EnrolmentOrder;
import com.lera.payment_service.repository.EnrolmentOrderRepository;
import com.lera.payment_service.service.VnPayService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The VNPay IPN is what turns an online order PAID when the payer never returns to the site.
 * Stubs are keyed on the exact parameter map / reference (not any()), so a test cannot pass
 * with the signature or lookup check removed.
 */
class PublicPaymentControllerIpnTest {

    private VnPayService vnPay;
    private EnrolmentOrderRepository orders;
    private PublicPaymentController controller;

    @BeforeEach
    void setUp() {
        vnPay = mock(VnPayService.class);
        orders = mock(EnrolmentOrderRepository.class);
        controller = new PublicPaymentController(vnPay, orders, null);
        when(vnPay.isSuccess(any())).thenCallRealMethod();
    }

    private static Map<String, String> params(String ref, String amountTimes100, String code) {
        Map<String, String> p = new HashMap<>();
        p.put("vnp_TxnRef", ref);
        p.put("vnp_Amount", amountTimes100);
        p.put("vnp_ResponseCode", code);
        p.put("vnp_TransactionStatus", code);
        p.put("vnp_TransactionNo", "14000001");
        p.put("vnp_SecureHash", "signed");
        return p;
    }

    private static EnrolmentOrder order(String ref, String status) {
        return EnrolmentOrder.builder().txnRef(ref).amount(new BigDecimal("2500000.00")).status(status).build();
    }

    private static String code(ResponseEntity<Map<String, String>> r) {
        assertNotNull(r.getBody());
        return r.getBody().get("RspCode");
    }

    @Test
    void validSuccessfulIpnMarksOrderPaid() {
        Map<String, String> p = params("LERA1", "250000000", "00");
        EnrolmentOrder o = order("LERA1", "PENDING");
        when(vnPay.verifyReturn(p)).thenReturn(true);
        when(orders.findByTxnRef("LERA1")).thenReturn(Optional.of(o));

        assertEquals("00", code(controller.vnpayIpn(p)));
        assertEquals("PAID", o.getStatus());
        assertNotNull(o.getPaidAt());
        assertEquals("14000001", o.getVnpTransactionNo());
        verify(orders).save(o);
    }

    @Test
    void badSignatureChangesNothing() {
        Map<String, String> p = params("LERA1", "250000000", "00");
        when(vnPay.verifyReturn(p)).thenReturn(false);

        assertEquals("97", code(controller.vnpayIpn(p)));
        verify(orders, never()).save(any());
    }

    @Test
    void unknownOrderIsReported() {
        Map<String, String> p = params("NOPE", "250000000", "00");
        when(vnPay.verifyReturn(p)).thenReturn(true);
        when(orders.findByTxnRef("NOPE")).thenReturn(Optional.empty());

        assertEquals("01", code(controller.vnpayIpn(p)));
        verify(orders, never()).save(any());
    }

    @Test
    void wrongAmountIsRejectedAndOrderStaysPending() {
        Map<String, String> p = params("LERA1", "100000", "00");
        EnrolmentOrder o = order("LERA1", "PENDING");
        when(vnPay.verifyReturn(p)).thenReturn(true);
        when(orders.findByTxnRef("LERA1")).thenReturn(Optional.of(o));

        assertEquals("04", code(controller.vnpayIpn(p)));
        assertEquals("PENDING", o.getStatus());
        verify(orders, never()).save(any());
    }

    @Test
    void repeatedIpnForPaidOrderIsIdempotent() {
        Map<String, String> p = params("LERA1", "250000000", "00");
        EnrolmentOrder o = order("LERA1", "PAID");
        when(vnPay.verifyReturn(p)).thenReturn(true);
        when(orders.findByTxnRef("LERA1")).thenReturn(Optional.of(o));

        assertEquals("02", code(controller.vnpayIpn(p)));
        assertEquals("PAID", o.getStatus());
        verify(orders, never()).save(any());
    }

    @Test
    void failedPaymentIpnMarksOrderFailedNotPaid() {
        Map<String, String> p = params("LERA1", "250000000", "24");
        EnrolmentOrder o = order("LERA1", "PENDING");
        when(vnPay.verifyReturn(p)).thenReturn(true);
        when(orders.findByTxnRef("LERA1")).thenReturn(Optional.of(o));

        assertEquals("00", code(controller.vnpayIpn(p)));
        assertEquals("FAILED", o.getStatus());
        assertNull(o.getPaidAt());
    }

    @Test
    void publicStatusExposesOnlyReferenceStatusAmount() {
        EnrolmentOrder o = order("LERA1", "PENDING");
        o.setParentName("Private Name");
        o.setPhone("0900000000");
        when(orders.findByTxnRef("LERA1")).thenReturn(Optional.of(o));

        Map<String, Object> body = controller.orderStatus("LERA1").getBody();
        assertNotNull(body);
        assertEquals(java.util.Set.of("reference", "status", "amount"), body.keySet());
        assertEquals("PENDING", body.get("status"));
    }
}

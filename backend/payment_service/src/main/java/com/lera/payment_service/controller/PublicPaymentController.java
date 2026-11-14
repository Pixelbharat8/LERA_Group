package com.lera.payment_service.controller;

import com.lera.payment_service.entity.EnrolmentOrder;
import com.lera.payment_service.repository.EnrolmentOrderRepository;
import com.lera.payment_service.service.VnPayService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.net.URI;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Public, unauthenticated payment endpoints for the website enrolment funnel.
 *
 * When VNPay is configured this creates a pending order and returns a real VNPay payment URL;
 * when it isn't, it reports {enabled:false} so the website falls back to the "reserve a place,
 * pay later" flow. No money can move until a VNPay merchant account is wired in via env.
 */
@RestController
@RequestMapping("/api/public/payment")
@RequiredArgsConstructor
@Slf4j
public class PublicPaymentController {

    private final VnPayService vnPayService;
    private final EnrolmentOrderRepository orderRepository;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    /** Authoritative course price (đồng) from the shared DB — never trust a client-supplied amount. */
    private Long lookupCoursePrice(String code) {
        if (code == null || code.isBlank()) return null;
        try {
            BigDecimal price = jdbcTemplate.queryForObject(
                "SELECT price FROM course_programs WHERE code = ? AND is_active = true",
                BigDecimal.class, code);
            return price == null ? null : price.longValue();
        } catch (Exception e) {
            return null;
        }
    }

    @Value("${app.frontend-url:http://localhost:3000}")
    private String frontendUrl;

    /** Is online payment available right now? Lets the website show/hide the "Pay online" option. */
    @GetMapping("/status")
    @PreAuthorize("permitAll()")
    public ResponseEntity<Map<String, Object>> status() {
        return ResponseEntity.ok(Map.of("enabled", vnPayService.isEnabled(), "provider", "vnpay"));
    }

    /**
     * Create a pending enrolment order. If VNPay is enabled, also return a signed payment URL the
     * browser should redirect to. Body: courseCode, amount (đồng), studentName, parentName, phone,
     * email, locale.
     */
    @PostMapping("/enrolment")
    @PreAuthorize("permitAll()")
    public ResponseEntity<Map<String, Object>> createEnrolmentPayment(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        // SECURITY: the payable amount is derived from the course's authoritative server-side
        // price — NEVER from the client. Otherwise a user could pay 1,000đ for a 5,000,000đ course
        // (the server signs whatever amount it's given, so VNPay would accept the tampered figure).
        String courseCode = str(body.get("courseCode"));
        Long coursePrice = lookupCoursePrice(courseCode);
        if (coursePrice == null || coursePrice <= 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "Unknown or unpriced course — cannot start payment"));
        }
        long amount = coursePrice;
        String txnRef = "LERA" + System.currentTimeMillis() + String.format("%04d", new Random().nextInt(10000));

        EnrolmentOrder order = EnrolmentOrder.builder()
                .txnRef(txnRef)
                .courseCode(courseCode)
                .amount(BigDecimal.valueOf(amount))
                .studentName(str(body.get("studentName")))
                .parentName(str(body.get("parentName")))
                .phone(str(body.get("phone")))
                .email(str(body.get("email")))
                .status("PENDING")
                .build();
        orderRepository.save(order);

        if (!vnPayService.isEnabled()) {
            // Honest: nothing to pay against yet — the website keeps the "reserve, pay later" flow.
            return ResponseEntity.ok(Map.of("enabled", false, "txnRef", txnRef));
        }

        String orderInfo = "LERA enrolment " + (order.getCourseCode() != null ? order.getCourseCode() : "") + " " + txnRef;
        String paymentUrl = vnPayService.buildPaymentUrl(txnRef, amount, orderInfo.trim(),
                str(body.get("locale")), clientIp(request));
        return ResponseEntity.ok(Map.of("enabled", true, "txnRef", txnRef, "paymentUrl", paymentUrl));
    }

    /**
     * VNPay return URL — the browser is redirected here after payment. Verify the signature, update
     * the order, then redirect the user to the website result page. Never trust the status without a
     * valid signature.
     */
    @GetMapping("/vnpay-return")
    @PreAuthorize("permitAll()")
    public ResponseEntity<Void> vnpayReturn(@RequestParam Map<String, String> params) {
        String result = "failed";
        String txnRef = params.get("vnp_TxnRef");
        boolean valid = vnPayService.verifyReturn(params);

        if (valid && txnRef != null) {
            EnrolmentOrder order = orderRepository.findByTxnRef(txnRef).orElse(null);
            if (order != null && "PAID".equals(order.getStatus())) {
                result = "success";
            } else if (order != null && applyGatewayResult(order, params)) {
                result = "success";
            }
        } else {
            log.warn("VNPay return with invalid signature for txnRef={}", txnRef);
            result = "invalid";
        }

        // The result page does not trust ?status — it re-reads the order via /order/{reference}.
        URI redirect = URI.create(frontendUrl + "/enroll/result?status=" + result
                + (txnRef != null ? "&ref=" + txnRef : ""));
        return ResponseEntity.status(HttpStatus.FOUND).location(redirect).build();
    }

    /**
     * VNPay IPN — the server-to-server confirmation. This, not the browser redirect, is what makes a
     * payment reliable: a payer who closes the tab after paying never hits /vnpay-return, and the
     * order would otherwise stay PENDING forever. Must be registered as the IPN URL in the VNPay
     * merchant portal. Responds with VNPay's RspCode contract; VNPay retries on anything but 00/02.
     */
    @GetMapping("/vnpay-ipn")
    @PreAuthorize("permitAll()")
    public ResponseEntity<Map<String, String>> vnpayIpn(@RequestParam Map<String, String> params) {
        try {
            if (!vnPayService.verifyReturn(params)) {
                log.warn("VNPay IPN with invalid signature for txnRef={}", params.get("vnp_TxnRef"));
                return ipn("97", "Invalid Checksum");
            }
            String txnRef = params.get("vnp_TxnRef");
            EnrolmentOrder order = txnRef == null ? null : orderRepository.findByTxnRef(txnRef).orElse(null);
            if (order == null) {
                return ipn("01", "Order not Found");
            }
            if (!amountMatches(order, params.get("vnp_Amount"))) {
                log.warn("VNPay IPN amount mismatch for txnRef={} (order {}, vnp_Amount {})",
                        txnRef, order.getAmount(), params.get("vnp_Amount"));
                return ipn("04", "Invalid Amount");
            }
            if ("PAID".equals(order.getStatus())) {
                return ipn("02", "Order already confirmed");
            }
            applyGatewayResult(order, params);
            return ipn("00", "Confirm Success");
        } catch (Exception e) {
            log.error("VNPay IPN processing failed", e);
            return ipn("99", "Unknown error");
        }
    }

    /**
     * Public order status by reference, for the post-payment result page. Returns ONLY
     * reference/status/amount — no payer details, since the reference travels in a URL.
     */
    @GetMapping("/order/{reference}")
    @PreAuthorize("permitAll()")
    public ResponseEntity<Map<String, Object>> orderStatus(@PathVariable("reference") String reference) {
        EnrolmentOrder order = orderRepository.findByTxnRef(reference).orElse(null);
        if (order == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Order not found"));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reference", order.getTxnRef());
        out.put("status", order.getStatus());
        out.put("amount", order.getAmount());
        return ResponseEntity.ok(out);
    }

    /**
     * Record a signature-verified VNPay result on an order that is not yet PAID. Shared by the
     * browser return and the IPN so the two cannot disagree. Returns true when the order is now PAID.
     * A PAID order is never downgraded; a FAILED one can still become PAID (a retried payment).
     */
    private boolean applyGatewayResult(EnrolmentOrder order, Map<String, String> params) {
        if ("PAID".equals(order.getStatus())) return true;
        boolean paid = vnPayService.isSuccess(params) && amountMatches(order, params.get("vnp_Amount"));
        order.setVnpResponseCode(params.get("vnp_ResponseCode"));
        order.setVnpTransactionNo(params.get("vnp_TransactionNo"));
        if (paid) {
            order.setStatus("PAID");
            order.setPaidAt(LocalDateTime.now());
        } else {
            order.setStatus("FAILED");
        }
        orderRepository.save(order);
        return paid;
    }

    /** vnp_Amount is the order amount ×100. An order must never be confirmed for a different sum. */
    private static boolean amountMatches(EnrolmentOrder order, String vnpAmount) {
        if (order.getAmount() == null || vnpAmount == null) return false;
        try {
            return order.getAmount().multiply(BigDecimal.valueOf(100)).compareTo(new BigDecimal(vnpAmount.trim())) == 0;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private static ResponseEntity<Map<String, String>> ipn(String code, String message) {
        Map<String, String> body = new LinkedHashMap<>();
        body.put("RspCode", code);
        body.put("Message", message);
        return ResponseEntity.ok(body);
    }

    // ---- helpers ----
    private static String str(Object o) { return o == null ? null : String.valueOf(o); }

    private static long parseAmount(Object o) {
        if (o == null) return 0;
        try {
            return (long) Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static String clientIp(HttpServletRequest request) {
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) return xff.split(",")[0].trim();
        return request.getRemoteAddr();
    }
}

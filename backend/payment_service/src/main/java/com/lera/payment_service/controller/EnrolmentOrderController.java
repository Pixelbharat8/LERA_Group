package com.lera.payment_service.controller;

import com.lera.payment_service.entity.EnrolmentOrder;
import com.lera.payment_service.repository.EnrolmentOrderRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Staff view of website enrolment orders (the public VNPay funnel). Until this existed a paid
 * online order was visible nowhere in the back office. Lives under /api/payments so it reuses the
 * existing gateway route and the Payments feature gate.
 */
@RestController
@RequestMapping("/api/payments/enrolment-orders")
@RequiredArgsConstructor
public class EnrolmentOrderController {

    private final EnrolmentOrderRepository orderRepository;

    /** Newest first, capped at 500. Same finance role set as InvoiceController. */
    @GetMapping
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','CHAIRMAN','CEO','DIRECTOR','CENTER_MANAGER','ACCOUNTANT')")
    public ResponseEntity<List<Map<String, Object>>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (EnrolmentOrder o : orderRepository.findTop500ByOrderByCreatedAtDesc()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", o.getId());
            m.put("reference", o.getTxnRef());
            m.put("courseCode", o.getCourseCode());
            m.put("amount", o.getAmount());
            m.put("studentName", o.getStudentName());
            m.put("parentName", o.getParentName());
            m.put("phone", o.getPhone());
            m.put("email", o.getEmail());
            m.put("status", o.getStatus());
            m.put("vnpTransactionNo", o.getVnpTransactionNo());
            m.put("vnpResponseCode", o.getVnpResponseCode());
            m.put("createdAt", o.getCreatedAt());
            m.put("paidAt", o.getPaidAt());
            out.add(m);
        }
        return ResponseEntity.ok(out);
    }
}

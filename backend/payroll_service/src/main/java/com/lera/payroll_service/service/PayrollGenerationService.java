package com.lera.payroll_service.service;

import com.lera.payroll_service.dto.GeneratePayrollRequest;
import com.lera.payroll_service.entity.PayrollRecord;
import com.lera.payroll_service.entity.TeacherSalaryConfig;
import com.lera.payroll_service.repository.BonusRepository;
import com.lera.payroll_service.repository.DeductionRepository;
import com.lera.payroll_service.repository.PayrollRepository;
import com.lera.payroll_service.repository.TeacherOvertimeRepository;
import com.lera.payroll_service.repository.TeacherSalaryConfigRepository;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@Service
@RequiredArgsConstructor
public class PayrollGenerationService {
    
    private static final Logger log = LoggerFactory.getLogger(PayrollGenerationService.class);

    private final PayrollRepository payrollRepository;
    private final TeacherSalaryConfigRepository salaryConfigRepository;
    private final BonusRepository bonusRepository;
    private final DeductionRepository deductionRepository;
    private final TeacherOvertimeRepository overtimeRepository;
    private final RestTemplate restTemplate;

    @Value("${identity.service.url:http://localhost:8081}")
    private String identityServiceUrl;

    @Value("${attendance.service.url:http://localhost:8085}")
    private String attendanceServiceUrl;

    @Value("${academy.service.url:http://localhost:8082}")
    private String academyServiceUrl;

    /**
     * Map a staff USER id -> TEACHER ENTITY id. teacher_sessions are keyed by the teacher
     * entity id (teachers.id), but staff come from identity keyed by user id — so we resolve
     * via academy's /api/teachers (which carries both id and userId).
     */
    private Map<String, String> fetchUserToTeacherEntityMap() {
        Map<String, String> map = new java.util.HashMap<>();
        try {
            ResponseEntity<List<Map<String, Object>>> response = restTemplate.exchange(
                    academyServiceUrl + "/api/teachers", HttpMethod.GET, forwardAuth(),
                    new ParameterizedTypeReference<List<Map<String, Object>>>() {});
            List<Map<String, Object>> teachers = response.getBody();
            if (teachers != null) {
                for (Map<String, Object> t : teachers) {
                    Object uid = t.get("userId");
                    Object tid = t.get("id");
                    if (uid != null && tid != null) map.put(uid.toString(), tid.toString());
                }
            }
        } catch (Exception e) {
            log.warn("Could not load teacher entity map from academy: {}", e.getMessage());
        }
        return map;
    }

    /**
     * Generate payroll for all staff (teachers, TAs, staff) based on attendance hours and salary configs.
     * This integrates with:
     * - Identity Service (staff list)
     * - Attendance Service (teaching hours from teacher_sessions)
     * - TeacherSalaryConfig (per-staff salary rates)
     */
    // Evict the cached payroll lists (PayrollService caches 'all' / per-centre / per-teacher for
    // 10 minutes) — generation writes through the repository, so without this the list kept
    // showing the pre-generation rows.
    @CacheEvict(value = "payroll", allEntries = true)
    @Transactional
    public List<PayrollRecord> generatePayrollForPeriod(GeneratePayrollRequest request) {
        LocalDate periodStart = LocalDate.parse(request.getPayPeriodStart());
        LocalDate periodEnd = LocalDate.parse(request.getPayPeriodEnd());

        // 1. Fetch all staff (TEACHER, TA, STAFF) from Identity Service
        List<Map<String, Object>> staff = fetchStaff();
        log.info("Found {} staff members to process for payroll", staff.size());

        // user id -> teacher entity id, so we can look up teaching hours (keyed by teacher entity id)
        Map<String, String> userToTeacher = fetchUserToTeacherEntityMap();

        List<PayrollRecord> generated = new ArrayList<>();

        for (Map<String, Object> staffMember : staff) {
            UUID staffId = UUID.fromString((String) staffMember.get("id"));
            String staffName = (String) staffMember.getOrDefault("fullname", "Unknown");
            String roleName = (String) staffMember.getOrDefault("roleName", "STAFF");
            
            // Centre. Identity's UserDTO emits FLAT centerId / centerName; this used to read a
            // nested "center" object that identity never sends, so every generated record was
            // saved with a null centre and the centre-scoped list never returned it. The nested
            // shape is still tolerated as a fallback.
            UUID centerId = toUuid(staffMember.get("centerId"));
            String centerName = toText(staffMember.get("centerName"));
            if (staffMember.get("center") instanceof Map<?, ?> center) {
                if (centerId == null) centerId = toUuid(center.get("id"));
                if (centerName == null) centerName = toText(center.get("name"));
            }

            // 2. Salary config (per employee — keyed by staff id, works for ANY role).
            // SKIP staff with no salary config rather than paying a fabricated default (previously
            // a flat 5,000,000 VND) into a real payslip — configure their salary first.
            TeacherSalaryConfig config = salaryConfigRepository.findByTeacherId(staffId).orElse(null);
            if (config == null) {
                log.warn("Skipping payroll for {} ({}) — no salary config. Set their salary before generating.",
                        staffName, staffId);
                continue;
            }
            BigDecimal baseSalary = config.getBaseSalary() != null ? config.getBaseSalary() : BigDecimal.ZERO;
            BigDecimal hourlyRate = config.getHourlyRate() != null ? config.getHourlyRate() : BigDecimal.ZERO;
            String salaryType = config.getSalaryType() != null ? config.getSalaryType() : "HOURLY";

            // 3. Hours worked this period. FULL-TIME / FIXED employees are paid a flat base
            //    salary with no hourly component. Only HOURLY/HYBRID/SESSION employees accrue
            //    hours: teachers/TAs from ACTUAL teaching sessions; any other such employee
            //    from their contracted standardHours (there is no staff time-clock).
            boolean paidHourly = "HOURLY".equalsIgnoreCase(salaryType)
                    || "HYBRID".equalsIgnoreCase(salaryType)
                    || "SESSION".equalsIgnoreCase(salaryType);
            BigDecimal teachingHours = BigDecimal.ZERO;
            if (paidHourly) {
                if ("TEACHER".equals(roleName) || "TA".equals(roleName)) {
                    String teacherEntityId = userToTeacher.getOrDefault(staffId.toString(), staffId.toString());
                    teachingHours = fetchTeachingHoursFromSessions(UUID.fromString(teacherEntityId), periodStart, periodEnd);
                } else if (config.getStandardHours() != null) {
                    teachingHours = config.getStandardHours();
                }
            }

            BigDecimal teachingAmount = hourlyRate.multiply(teachingHours != null ? teachingHours : BigDecimal.ZERO);

            // Approved bonuses and active deductions created within this pay period
            // flow into the payslip (previously hardcoded to zero, so they were
            // silently dropped from auto-generated pay). Date-based association on
            // created_at pays each exactly once per non-overlapping period.
            java.time.LocalDateTime periodStartDt = periodStart.atStartOfDay();
            java.time.LocalDateTime periodEndDt = periodEnd.plusDays(1).atStartOfDay();
            BigDecimal bonus = bonusRepository.sumApprovedForTeacherInRange(staffId, periodStartDt, periodEndDt);
            if (bonus == null) bonus = BigDecimal.ZERO;
            BigDecimal deductions = deductionRepository.sumActiveForTeacherInRange(staffId, periodStartDt, periodEndDt);
            if (deductions == null) deductions = BigDecimal.ZERO;

            // Approved overtime worked on dates within the period (by overtime_date).
            BigDecimal overtime = overtimeRepository.sumApprovedForTeacherInRange(staffId, periodStart, periodEnd);
            if (overtime == null) overtime = BigDecimal.ZERO;

            BigDecimal totalAmount = baseSalary.add(teachingAmount).add(bonus).add(overtime).subtract(deductions);

            // 4. Find-or-create the PayrollRecord — re-running generation for the same period
            //    must UPDATE the existing row, not insert a duplicate.
            PayrollRecord existing = payrollRepository
                    .findByTeacherIdAndPayPeriodStartAndPayPeriodEnd(staffId, periodStart, periodEnd)
                    .orElse(null);
            // Never overwrite a payslip that's already been approved or paid.
            if (existing != null && ("PAID".equalsIgnoreCase(existing.getStatus())
                    || "APPROVED".equalsIgnoreCase(existing.getStatus()))) {
                generated.add(existing);
                continue;
            }
            PayrollRecord payroll = existing != null ? existing : new PayrollRecord();
            payroll.setTeacherId(staffId);
            payroll.setTeacherName(staffName);
            payroll.setCenterName(centerName);
            payroll.setCenterId(centerId);
            payroll.setPayPeriodStart(periodStart);
            payroll.setPayPeriodEnd(periodEnd);
            payroll.setBaseSalary(baseSalary);
            payroll.setTeachingHours(teachingHours);
            payroll.setHourlyRate(hourlyRate);
            payroll.setTeachingAmount(teachingAmount);
            payroll.setBonus(bonus);
            payroll.setDeductions(deductions);
            payroll.setOvertime(overtime);
            payroll.setTotalAmount(totalAmount);
            payroll.setCurrency("VND");
            payroll.setStatus("PENDING");
            payroll.setNotes("Auto-generated for period: " + periodStart + " to " + periodEnd + " [" + roleName + "]");

            PayrollRecord saved = payrollRepository.save(payroll);
            generated.add(saved);

            log.info("Generated payroll for {}: {} ({}h, {} center) => {} VND", 
                    roleName, staffName, teachingHours, centerName, totalAmount);
        }

        return generated;
    }
    
    private static String toText(Object value) {
        return value instanceof String str && !str.isBlank() ? str : null;
    }

    private static UUID toUuid(Object value) {
        if (value instanceof UUID u) return u;
        if (value == null) return null;
        try {
            return UUID.fromString(value.toString());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * Get default salary configuration if teacher doesn't have one
     */
    private TeacherSalaryConfig getDefaultSalaryConfig() {
        TeacherSalaryConfig config = new TeacherSalaryConfig();
        config.setBaseSalary(new BigDecimal("5000000")); // 5M VND default
        config.setHourlyRate(new BigDecimal("200000"));  // 200K VND per hour default
        config.setSalaryType("HOURLY");
        config.setStatus("ACTIVE");
        return config;
    }

    /**
     * Fetch all staff (TEACHER, TA, STAFF) from Identity Service
     */
    /**
     * Build an HttpEntity that forwards the caller's JWT so downstream services
     * (identity, attendance) authenticate the request. Without this, those calls
     * 401 and payroll generation silently finds 0 staff / 0 hours.
     */
    private HttpEntity<Void> forwardAuth() {
        HttpHeaders headers = new HttpHeaders();
        var attrs = RequestContextHolder.getRequestAttributes();
        if (attrs instanceof ServletRequestAttributes sra) {
            String auth = sra.getRequest().getHeader(HttpHeaders.AUTHORIZATION);
            if (auth != null && !auth.isBlank()) headers.set(HttpHeaders.AUTHORIZATION, auth);
        }
        return new HttpEntity<>(headers);
    }

    private List<Map<String, Object>> fetchStaff() {
        try {
            String url = identityServiceUrl + "/api/users";
            ResponseEntity<List<Map<String, Object>>> response = restTemplate.exchange(
                    url,
                    HttpMethod.GET,
                    forwardAuth(),
                    new ParameterizedTypeReference<List<Map<String, Object>>>() {}
            );

            List<Map<String, Object>> users = response.getBody();
            if (users == null) return Collections.emptyList();

            // Filter TEACHER, TA, and STAFF roles
            return users.stream()
                    .filter(u -> {
                        String role = (String) u.get("roleName");
                        return "TEACHER".equals(role) || "TA".equals(role) || "STAFF".equals(role);
                    })
                    .toList();
        } catch (Exception e) {
            log.error("Failed to fetch staff from Identity Service", e);
            return Collections.emptyList();
        }
    }

    /**
     * Fetch total teaching hours for a teacher from NEW Teacher Sessions endpoint
     */
    private BigDecimal fetchTeachingHoursFromSessions(UUID teacherId, LocalDate start, LocalDate end) {
        try {
            // NEW endpoint: GET /api/teacher-sessions/teacher/{teacherId}/hours?startDate={start}&endDate={end}
            String url = String.format(
                attendanceServiceUrl + "/api/teacher-sessions/teacher/%s/hours?startDate=%s&endDate=%s",
                teacherId, start, end
            );
            
            ResponseEntity<Map<String, Object>> response = restTemplate.exchange(
                    url,
                    HttpMethod.GET,
                    forwardAuth(),
                    new ParameterizedTypeReference<Map<String, Object>>() {}
            );

            Map<String, Object> data = response.getBody();
            if (data == null || !data.containsKey("totalHours")) {
                log.warn("No teaching hours found for teacher {}", teacherId);
                return BigDecimal.ZERO;
            }

            Object totalHoursObj = data.get("totalHours");
            BigDecimal totalHours = new BigDecimal(String.valueOf(totalHoursObj));
            
            log.info("Fetched {} teaching hours for teacher {} from sessions", totalHours, teacherId);
            return totalHours;

        } catch (Exception e) {
            log.error("Failed to fetch teaching hours for teacher {} from sessions endpoint", teacherId, e);
            return BigDecimal.ZERO;
        }
    }
}

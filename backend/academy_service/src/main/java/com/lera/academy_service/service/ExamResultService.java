package com.lera.academy_service.service;
import com.lera.academy_service.entity.ExamResult;
import com.lera.academy_service.repository.ExamRepository;
import com.lera.academy_service.repository.ExamResultRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.util.*;
@Service @RequiredArgsConstructor
public class ExamResultService {
    private static final BigDecimal HUNDRED = new BigDecimal("100");
    private final ExamResultRepository repo;
    private final ExamRepository examRepo;
    public Page<ExamResult> getAll(Pageable pageable) { return repo.findAll(pageable); }
    public Optional<ExamResult> getById(UUID id) { return repo.findById(id); }
    @Transactional public ExamResult save(ExamResult e) { applyDerived(e); validate(e); return repo.save(e); }

    /**
     * Derive maxScore / percentage / passed from the score. Results saved through
     * /api/exam-results used to be stored exactly as the client sent them, so unless the browser
     * happened to send {@code passed} it stayed at the entity default (false) — a 9/10 was
     * recorded as a fail. Same rule as the bulk path in GradeController: pass = score ≥ the
     * exam's passing score when one is set, otherwise percentage ≥ 50.
     */
    private void applyDerived(ExamResult e) {
        if (e.getScore() == null) return;
        // A result that carries a score IS graded. The bulk gradebook path and edits never sent a
        // status, so those rows stayed null and were missing from every "Graded" count.
        if (e.getStatus() == null || e.getStatus().isBlank()) e.setStatus("GRADED");
        var exam = e.getExamId() == null ? null : examRepo.findById(e.getExamId()).orElse(null);
        BigDecimal max = exam != null && exam.getMaxScore() != null && exam.getMaxScore().signum() > 0
                ? exam.getMaxScore() : e.getMaxScore();
        if (max == null || max.signum() <= 0) return;
        e.setMaxScore(max);
        BigDecimal pct = e.getScore().multiply(HUNDRED).divide(max, 2, java.math.RoundingMode.HALF_UP);
        e.setPercentage(pct);
        BigDecimal passing = exam == null ? null : exam.getPassingScore();
        e.setPassed(passing != null
                ? e.getScore().compareTo(passing) >= 0
                : pct.compareTo(new BigDecimal("50")) >= 0);
    }
    @Transactional public void deleteById(UUID id) { repo.deleteById(id); }

    /**
     * Guard exam-result data quality: a non-negative score no greater than the exam's maxScore,
     * and a percentage within 0..100. (Previously results were saved unvalidated, so a score above
     * the maximum, a negative score, or an impossible percentage could be recorded.) To permit
     * bonus points above the maximum, relax the score-vs-maxScore check below.
     */
    private void validate(ExamResult e) {
        if (e.getScore() != null) {
            if (e.getScore().signum() < 0) {
                throw new IllegalArgumentException("Score cannot be negative");
            }
            if (e.getExamId() != null) {
                examRepo.findById(e.getExamId()).ifPresent(exam -> {
                    if (exam.getMaxScore() != null && exam.getMaxScore().signum() > 0
                            && e.getScore().compareTo(exam.getMaxScore()) > 0) {
                        throw new IllegalArgumentException(
                                "Score " + e.getScore() + " exceeds the exam maximum of " + exam.getMaxScore());
                    }
                });
            }
        }
        if (e.getPercentage() != null
                && (e.getPercentage().signum() < 0 || e.getPercentage().compareTo(HUNDRED) > 0)) {
            throw new IllegalArgumentException("Percentage must be between 0 and 100");
        }
    }
}

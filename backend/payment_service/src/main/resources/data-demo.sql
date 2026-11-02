-- =====================================================
-- LERA Payment Service - Seed Data
-- =====================================================
-- This file creates initial data for payments, invoices, fee rules, discounts, scholarships
-- Uses PostgreSQL ON CONFLICT for upsert operations
--
-- ⚠️  NEVER use gen_random_uuid() for a seed row's id.
-- Spring Boot re-runs this file on EVERY startup (spring.sql.init.mode=always in dev; it is
-- 'never' in prod, so prod is unaffected). A random id can never collide, so ON CONFLICT DO
-- NOTHING silently does nothing to stop it and the row is INSERTED AGAIN on every boot.
-- That is exactly what happened here: payments/fee_receipts/refunds/student_fee_plans/
-- ledger_entries each re-seeded per restart until the dev DB held 14 copies of every payment
-- and reported ~14x the real revenue. Every seed row now has a FIXED id so ON CONFLICT works
-- and re-seeding is a genuine no-op.

-- =====================================================
-- FEE_RULES (Fee structures for courses)
-- =====================================================
INSERT INTO fee_rules (id, name, description, category, calculation_type, amount, scope, center_id, is_active, effective_from, created_at, updated_at)
VALUES 
    ('f0000000-0000-0000-0000-000000000001', 'LERA Starters Monthly', 'Monthly fee for LERA Starters program (Ages 2-4)', 'TUITION', 'FIXED', 2500000, 'PROGRAM', 'c0000000-0000-0000-0000-000000000001', true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000002', 'LERA Explorers Monthly', 'Monthly fee for LERA Explorers program (Ages 5-6)', 'TUITION', 'FIXED', 2800000, 'PROGRAM', 'c0000000-0000-0000-0000-000000000001', true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000003', 'LERA Primary Monthly', 'Monthly fee for LERA Primary program (Ages 7-10)', 'TUITION', 'FIXED', 3000000, 'PROGRAM', 'c0000000-0000-0000-0000-000000000001', true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000004', 'LERA Teens Monthly', 'Monthly fee for LERA Teens program (Ages 11-14)', 'TUITION', 'FIXED', 3500000, 'PROGRAM', 'c0000000-0000-0000-0000-000000000002', true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000005', 'IELTS Prep Monthly', 'Monthly fee for IELTS Preparation program', 'TUITION', 'FIXED', 4500000, 'PROGRAM', 'c0000000-0000-0000-0000-000000000001', true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000006', 'Registration Fee', 'One-time registration fee for new students', 'REGISTRATION', 'FIXED', 500000, 'GLOBAL', NULL, true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000007', 'Materials Fee - Starters', 'Learning materials for Starters program', 'MATERIAL', 'FIXED', 800000, 'PROGRAM', NULL, true, '2024-01-01', NOW(), NOW()),
    ('f0000000-0000-0000-0000-000000000008', 'Materials Fee - IELTS', 'Test prep materials and practice tests', 'MATERIAL', 'FIXED', 1200000, 'PROGRAM', NULL, true, '2024-01-01', NOW(), NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- LATE_FEE_RULES (Late payment penalties)
-- =====================================================
INSERT INTO late_fee_rules (id, rule_name, fee_type, fee_value, grace_period_days, days_after_due, compound_interest, is_active, created_at, updated_at)
VALUES
    ('10000000-0000-0000-0000-000000000001', 'Standard Late Fee', 'PERCENTAGE', 5.00, 7, 7, false, true, NOW(), NOW()),
    ('10000000-0000-0000-0000-000000000002', 'Extended Late Fee', 'PERCENTAGE', 10.00, 30, 30, false, true, NOW(), NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- DISCOUNTS (Available discounts)
-- =====================================================
INSERT INTO discounts (id, code, name, discount_type, discount_value, min_purchase, valid_from, valid_to, max_uses, current_uses, is_active, created_at)
VALUES
    ('d0000000-0000-0000-0001-000000000001', 'EARLYBIRD2024', 'Early Bird 2024', 'PERCENTAGE', 10.00, 1000000, '2024-01-01', '2024-03-31', 100, 45, true, NOW()),
    ('d0000000-0000-0000-0001-000000000002', 'SIBLING', 'Sibling Discount', 'PERCENTAGE', 15.00, 1000000, '2024-01-01', '2024-12-31', NULL, 23, true, NOW()),
    ('d0000000-0000-0000-0001-000000000003', 'ANNUAL', 'Annual Package', 'FIXED', 5000000, 20000000, '2024-01-01', '2024-12-31', NULL, 12, true, NOW()),
    ('d0000000-0000-0000-0001-000000000004', 'REFERRAL', 'Referral Bonus', 'FIXED', 500000, 2000000, '2024-01-01', '2024-12-31', NULL, 67, true, NOW()),
    ('d0000000-0000-0000-0001-000000000005', 'SUMMER20', 'Summer Camp Special', 'PERCENTAGE', 20.00, 3000000, '2024-05-01', '2024-07-31', 200, 0, true, NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- SCHOLARSHIPS (Financial aid programs)
-- =====================================================
INSERT INTO scholarships (id, scholarship_name, scholarship_code, description, scholarship_type, discount_type, discount_value, max_discount_amount, eligibility_criteria, is_active, created_at, updated_at)
VALUES
    ('50000000-0000-0000-0001-000000000001', 'Academic Excellence', 'SCH-EXCELLENCE', 'Full scholarship for outstanding English students', 'MERIT', 'PERCENTAGE', 100.00, 50000000, 'IELTS 7.5+ or Cambridge CAE pass', true, NOW(), NOW()),
    ('50000000-0000-0000-0001-000000000002', 'Financial Need', 'SCH-NEED', '50% tuition support for qualifying families', 'NEED_BASED', 'PERCENTAGE', 50.00, 25000000, 'Household income below threshold', true, NOW(), NOW()),
    ('50000000-0000-0000-0001-000000000003', 'Academic Merit', 'SCH-MERIT', '30% off for high academic achievers', 'MERIT', 'PERCENTAGE', 30.00, 15000000, 'GPA 8.5 or above', true, NOW(), NOW()),
    ('50000000-0000-0000-0001-000000000004', 'Community Service', 'SCH-SERVICE', '25% scholarship for community volunteers', 'MERIT', 'PERCENTAGE', 25.00, 12500000, '100+ volunteer hours', true, NOW(), NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- PAYMENT_METHODS (Accepted payment methods)
-- =====================================================
INSERT INTO payment_methods (id, method_name, method_code, description, method_type, is_active, is_online, transaction_fee_percentage, created_at, updated_at)
VALUES
    ('20000000-0000-0000-0000-000000000001', 'Cash', 'CASH', 'Cash payment at center', 'CASH', true, false, 0.00, NOW(), NOW()),
    ('20000000-0000-0000-0000-000000000002', 'Bank Transfer', 'BANK_TRANSFER', 'Direct bank transfer', 'BANK_TRANSFER', true, false, 0.00, NOW(), NOW()),
    ('20000000-0000-0000-0000-000000000003', 'VNPay', 'VNPAY', 'VNPay online payment', 'ONLINE', true, true, 1.50, NOW(), NOW()),
    ('20000000-0000-0000-0000-000000000004', 'Momo', 'MOMO', 'Momo e-wallet', 'E_WALLET', true, true, 1.00, NOW(), NOW()),
    ('20000000-0000-0000-0000-000000000005', 'Credit Card', 'CARD', 'Visa/Mastercard', 'CARD', true, true, 2.50, NOW(), NOW()),
    ('20000000-0000-0000-0000-000000000006', 'ZaloPay', 'ZALOPAY', 'ZaloPay e-wallet', 'E_WALLET', true, true, 1.00, NOW(), NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- INVOICES (Sample invoices)
-- =====================================================
INSERT INTO invoices (id, invoice_number, student_id, center_id, subtotal, discount_amount, tax_amount, total_amount, currency, status, due_date, notes, created_at, updated_at)
VALUES 
    ('30000000-0000-0000-0000-000000000001', 'INV-2024-001', '50000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 3000000, 300000, 0, 2700000, 'VND', 'PAID', '2024-02-15', 'January fees - LERA Starters + Explorers', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000002', 'INV-2024-002', '50000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000001', 2500000, 250000, 0, 2250000, 'VND', 'PAID', '2024-02-15', 'January fees - LERA Starters', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000003', 'INV-2024-003', '50000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000001', 6000000, 0, 0, 6000000, 'VND', 'PAID', '2024-02-15', 'January fees - LERA Primary + Phonics', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000004', 'INV-2024-004', '50000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-000000000001', 2800000, 0, 0, 2800000, 'VND', 'PENDING', '2024-03-15', 'March fees - LERA Explorers', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000005', 'INV-2024-005', '50000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-000000000002', 8000000, 1200000, 0, 6800000, 'VND', 'PAID', '2024-02-15', 'January fees - LERA Teens + IELTS Prep (Sibling discount)', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000006', 'INV-2024-006', '50000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-000000000002', 4500000, 0, 0, 4500000, 'VND', 'OVERDUE', '2024-02-28', 'February fees - IELTS Intensive', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000007', 'INV-2024-007', '50000000-0000-0000-0000-000000000007', 'c0000000-0000-0000-0000-000000000003', 4000000, 0, 0, 4000000, 'VND', 'PENDING', '2024-03-15', 'March fees - Business English', NOW(), NOW()),
    ('30000000-0000-0000-0000-000000000008', 'INV-2024-008', '50000000-0000-0000-0000-000000000008', 'c0000000-0000-0000-0000-000000000003', 2500000, 500000, 0, 2000000, 'VND', 'PAID', '2024-02-15', 'January fees - LERA Starters (Referral discount)', NOW(), NOW())
ON CONFLICT (invoice_number) DO UPDATE SET
    status = EXCLUDED.status,
    updated_at = NOW();

-- =====================================================
-- PAYMENTS (Payment records)
-- =====================================================
INSERT INTO payments (id, invoice_id, center_id, student_id, payment_method, amount, currency, transaction_id, payment_gateway, status, paid_at, notes, created_at)
VALUES 
    ('aa000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'BANK_TRANSFER', 2700000, 'VND', 'TXN-2024-001', 'VCB', 'COMPLETED', NOW() - INTERVAL '3 days', 'Bank transfer confirmed', NOW() - INTERVAL '3 days'),
    ('aa000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'VNPAY', 2250000, 'VND', 'VNP-2024-002', 'VNPAY', 'COMPLETED', NOW() - INTERVAL '40 days', 'VNPay payment successful', NOW() - INTERVAL '40 days'),
    ('aa000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', 'CASH', 6000000, 'VND', 'CASH-2024-003', NULL, 'COMPLETED', NOW() - INTERVAL '70 days', 'Cash payment received', NOW() - INTERVAL '70 days'),
    ('aa000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000005', 'MOMO', 4590000, 'VND', 'MOMO-2024-005', 'MOMO', 'COMPLETED', NOW() - INTERVAL '100 days', 'Momo payment confirmed', NOW() - INTERVAL '100 days'),
    ('aa000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000008', 'c0000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000008', 'CARD', 2000000, 'VND', 'CARD-2024-008', 'STRIPE', 'COMPLETED', NOW() - INTERVAL '130 days', 'Credit card payment processed', NOW() - INTERVAL '130 days')
ON CONFLICT DO NOTHING;

-- =====================================================
-- FEE_RECEIPTS (Payment receipts)
-- =====================================================
INSERT INTO fee_receipts (id, receipt_number, payment_id, student_id, amount, payment_method, receipt_date, created_at)
VALUES
    ('ab000000-0000-0000-0000-000000000001', 'RCP-2024-001', 'aa000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 2700000, 'BANK_TRANSFER', '2024-01-20', NOW()),
    ('ab000000-0000-0000-0000-000000000002', 'RCP-2024-002', 'aa000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002', 2250000, 'VNPAY', '2024-01-22', NOW()),
    ('ab000000-0000-0000-0000-000000000003', 'RCP-2024-003', 'aa000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000003', 6000000, 'CASH', '2024-01-18', NOW()),
    ('ab000000-0000-0000-0000-000000000004', 'RCP-2024-004', 'aa000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000005', 4590000, 'MOMO', '2024-01-25', NOW()),
    ('ab000000-0000-0000-0000-000000000005', 'RCP-2024-005', 'aa000000-0000-0000-0000-000000000005', '50000000-0000-0000-0000-000000000008', 2000000, 'CARD', '2024-01-28', NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- REFUNDS (Refund records)
-- =====================================================
-- status APPROVED is what FinanceDashboardService sums into refundedAmount; the refund is
-- attributed to a centre through the payment it refunds, so payment_id must be set.
INSERT INTO refunds (id, payment_id, amount, currency, reason, status, processed_at, created_at, updated_at)
VALUES
    ('ac000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000001', 500000, 'VND', 'Class cancelled by academy', 'APPROVED', '2024-02-03 15:00:00', NOW(), NOW()),
    ('ac000000-0000-0000-0000-000000000002', 'aa000000-0000-0000-0000-000000000004', 1000000, 'VND', 'Student withdrawal - medical reason', 'PENDING', NULL, NOW(), NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- STUDENT_FEE_PLANS (Individual student payment plans)
-- =====================================================
INSERT INTO student_fee_plans (id, student_id, plan_name, total_amount, installment_amount, installments, status, start_date, end_date, created_at, updated_at)
VALUES
    ('ad000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', 'Annual English Program Plan', 42000000, 3500000, 12, 'ACTIVE', '2024-01-01', '2024-12-31', NOW(), NOW()),
    ('ad000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000005', 'Multi-Course Package', 60000000, 5000000, 12, 'ACTIVE', '2024-01-01', '2024-12-31', NOW(), NOW())
ON CONFLICT DO NOTHING;

-- =====================================================
-- LEDGER_ENTRIES (Financial ledger)
-- =====================================================
-- FinanceDashboardService sums credit_amount/debit_amount WHERE status='POSTED', so entries must
-- be POSTED and use the credit/debit columns (there is no single "amount" column on this table).
INSERT INTO ledger_entries (id, entry_type, credit_amount, debit_amount, description, reference_type, reference_id, center_id, status, transaction_date, created_at, updated_at)
VALUES
    ('ae000000-0000-0000-0000-000000000001', 'CREDIT', 2700000, 0, 'Payment received - INV-2024-001', 'INVOICE', '30000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'POSTED', '2024-01-20', NOW(), NOW()),
    ('ae000000-0000-0000-0000-000000000002', 'CREDIT', 2250000, 0, 'Payment received - INV-2024-002', 'INVOICE', '30000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000001', 'POSTED', '2024-01-22', NOW(), NOW()),
    ('ae000000-0000-0000-0000-000000000003', 'CREDIT', 6000000, 0, 'Payment received - INV-2024-003', 'INVOICE', '30000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000001', 'POSTED', '2024-01-18', NOW(), NOW()),
    ('ae000000-0000-0000-0000-000000000004', 'CREDIT', 4590000, 0, 'Payment received - INV-2024-005', 'INVOICE', '30000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-000000000002', 'POSTED', '2024-01-25', NOW(), NOW()),
    ('ae000000-0000-0000-0000-000000000005', 'DEBIT', 0, 500000, 'Refund processed - Class cancelled', 'REFUND', NULL, 'c0000000-0000-0000-0000-000000000001', 'POSTED', '2024-02-03', NOW(), NOW())
ON CONFLICT DO NOTHING;

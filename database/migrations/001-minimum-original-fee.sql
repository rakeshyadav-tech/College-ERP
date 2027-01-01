-- Existing installations only. If a check fails, review the historical rows; do not delete them.
USE college_erp;
ALTER TABLE course_fee_structures ADD CONSTRAINT plan_fee_minimum CHECK (total_fee >= 12);
ALTER TABLE fee_assignments ADD CONSTRAINT assigned_fee_minimum CHECK (total_fee >= 12);
ALTER TABLE installments ADD CONSTRAINT installment_minimum CHECK (amount_due >= 1);

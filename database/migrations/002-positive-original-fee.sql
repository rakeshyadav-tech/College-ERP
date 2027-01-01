-- For existing installations, whether or not migration 001 was applied.
-- No historical amounts are changed. MySQL rejects a positive check if existing fees are zero.
USE college_erp;

SET @ddl = CONCAT('ALTER TABLE course_fee_structures ',
    IF(EXISTS(SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE()
        AND table_name = 'course_fee_structures' AND constraint_name = 'plan_fee_minimum'), 'DROP CHECK plan_fee_minimum, ', ''),
    'ADD CONSTRAINT plan_fee_positive CHECK (total_fee > 0)');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

SET @ddl = CONCAT('ALTER TABLE fee_assignments ',
    IF(EXISTS(SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE()
        AND table_name = 'fee_assignments' AND constraint_name = 'assigned_fee_minimum'), 'DROP CHECK assigned_fee_minimum, ', ''),
    'ADD CONSTRAINT assigned_fee_positive CHECK (total_fee > 0)');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE()
    AND table_name = 'installments' AND constraint_name = 'installment_minimum'),
    'ALTER TABLE installments DROP CHECK installment_minimum', 'SELECT 1');
PREPARE ddl FROM @ddl;
EXECUTE ddl;
DEALLOCATE PREPARE ddl;

CREATE DATABASE IF NOT EXISTS college_erp CHARACTER SET utf8mb4;
USE college_erp;

CREATE TABLE courses (
    course_id INT AUTO_INCREMENT PRIMARY KEY,
    course_name VARCHAR(255) NOT NULL UNIQUE,
    duration_months INT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (CHAR_LENGTH(TRIM(course_name)) > 0),
    CHECK (duration_months > 0),
    CHECK (is_active IN (0, 1))
) ENGINE = InnoDB;

CREATE TABLE course_fee_structures (
    fee_structure_id INT AUTO_INCREMENT PRIMARY KEY,
    course_id INT NOT NULL,
    academic_year VARCHAR(32) NOT NULL,
    version_no INT NOT NULL,
    total_fee DECIMAL(12,2) NOT NULL,
    installment_count INT NOT NULL DEFAULT 12,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (course_id) REFERENCES courses (course_id),
    UNIQUE (course_id, academic_year, version_no),
    CHECK (CHAR_LENGTH(TRIM(academic_year)) > 0),
    CHECK (version_no > 0),
    CONSTRAINT plan_fee_positive CHECK (total_fee > 0),
    CHECK (total_fee >= 0 AND total_fee = FLOOR(total_fee)),
    CHECK (installment_count = 12),
    CHECK (is_active IN (0, 1))
) ENGINE = InnoDB;

CREATE TABLE students (
    student_id INT AUTO_INCREMENT PRIMARY KEY,
    registration_no VARCHAR(255) NOT NULL UNIQUE,
    first_name VARCHAR(255) NOT NULL,
    last_name VARCHAR(255) NOT NULL,
    date_of_birth BLOB NOT NULL,
    gender VARCHAR(64) NOT NULL,
    phone BLOB NOT NULL,
    email VARCHAR(254),
    address BLOB NOT NULL,
    guardian_name VARCHAR(255) NOT NULL,
    guardian_phone BLOB NOT NULL,
    course_id INT NOT NULL,
    enrollment_date DATE NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (course_id) REFERENCES courses (course_id),
    CHECK (CHAR_LENGTH(TRIM(registration_no)) > 0),
    CHECK (CHAR_LENGTH(TRIM(first_name)) > 0),
    CHECK (CHAR_LENGTH(TRIM(last_name)) > 0),
    CHECK (CHAR_LENGTH(TRIM(gender)) > 0),
    CHECK (CHAR_LENGTH(TRIM(guardian_name)) > 0),
    CHECK (OCTET_LENGTH(date_of_birth) > 0),
    CHECK (OCTET_LENGTH(phone) > 0),
    CHECK (OCTET_LENGTH(address) > 0),
    CHECK (OCTET_LENGTH(guardian_phone) > 0),
    CHECK (is_active IN (0, 1))
) ENGINE = InnoDB;

CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(255) NOT NULL UNIQUE,
    password_hash CHAR(60) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    role VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    student_id INT UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    must_change_password BOOLEAN NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students (student_id),
    CHECK (CHAR_LENGTH(TRIM(username)) > 0),
    CHECK (CHAR_LENGTH(password_hash) = 60),
    CHECK ((role = 'Student' AND student_id IS NOT NULL)
        OR (role IN ('Admin', 'Accountant') AND student_id IS NULL)),
    CHECK (is_active IN (0, 1)),
    CHECK (must_change_password IN (0, 1))
) ENGINE = InnoDB;

CREATE TABLE fee_assignments (
    fee_assignment_id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    fee_structure_id INT NOT NULL,
    total_fee DECIMAL(12,2) NOT NULL,
    installment_count INT NOT NULL,
    first_due_date DATE NOT NULL,
    assigned_date DATE NOT NULL,
    status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'Active',
    cancelled_by INT,
    cancelled_at DATETIME,
    cancel_reason TEXT,
    FOREIGN KEY (student_id) REFERENCES students (student_id),
    FOREIGN KEY (fee_structure_id) REFERENCES course_fee_structures (fee_structure_id),
    FOREIGN KEY (cancelled_by) REFERENCES users (user_id),
    UNIQUE KEY one_active_assignment (student_id, fee_structure_id, (CASE WHEN status = 'Active' THEN 1 ELSE NULL END)),
    CONSTRAINT assigned_fee_positive CHECK (total_fee > 0),
    CHECK (total_fee >= 0 AND total_fee = FLOOR(total_fee)),
    CHECK (installment_count = 12),
    CHECK ((status = 'Active' AND cancelled_by IS NULL AND cancelled_at IS NULL AND cancel_reason IS NULL)
        OR (status = 'Cancelled' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL
            AND cancel_reason IS NOT NULL AND CHAR_LENGTH(TRIM(cancel_reason)) > 0))
) ENGINE = InnoDB;

CREATE TABLE installments (
    installment_id INT AUTO_INCREMENT PRIMARY KEY,
    fee_assignment_id INT NOT NULL,
    installment_number INT NOT NULL,
    due_date DATE NOT NULL,
    amount_due DECIMAL(12,2) NOT NULL,
    FOREIGN KEY (fee_assignment_id) REFERENCES fee_assignments (fee_assignment_id),
    UNIQUE (fee_assignment_id, installment_number),
    CHECK (installment_number BETWEEN 1 AND 12),
    CHECK (amount_due >= 0 AND amount_due = FLOOR(amount_due))
) ENGINE = InnoDB;

CREATE TABLE payments (
    payment_id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    payment_date DATE NOT NULL,
    payment_method VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    reference_number VARCHAR(255),
    receipt_number VARCHAR(255) NOT NULL UNIQUE,
    recorded_by INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students (student_id),
    FOREIGN KEY (recorded_by) REFERENCES users (user_id),
    CHECK (amount > 0 AND amount = FLOOR(amount)),
    CHECK (payment_method IN ('Cash', 'Bank Transfer')),
    CHECK (CHAR_LENGTH(TRIM(receipt_number)) > 0),
    CHECK (payment_date <= DATE(created_at))
) ENGINE = InnoDB;

CREATE TABLE payment_allocations (
    allocation_id INT AUTO_INCREMENT PRIMARY KEY,
    payment_id INT NOT NULL,
    installment_id INT NOT NULL,
    allocated_amount DECIMAL(12,2) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (payment_id) REFERENCES payments (payment_id),
    FOREIGN KEY (installment_id) REFERENCES installments (installment_id),
    CHECK (allocated_amount > 0 AND allocated_amount = FLOOR(allocated_amount))
) ENGINE = InnoDB;

CREATE TABLE payment_reversals (
    reversal_id INT AUTO_INCREMENT PRIMARY KEY,
    payment_id INT NOT NULL UNIQUE,
    reason TEXT NOT NULL,
    reversed_by INT NOT NULL,
    reversal_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (payment_id) REFERENCES payments (payment_id),
    FOREIGN KEY (reversed_by) REFERENCES users (user_id),
    CHECK (CHAR_LENGTH(TRIM(reason)) > 0)
) ENGINE = InnoDB;

CREATE TABLE fee_adjustments (
    adjustment_id INT AUTO_INCREMENT PRIMARY KEY,
    fee_assignment_id INT NOT NULL,
    adjustment_type VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    reason TEXT NOT NULL,
    approved_by INT NOT NULL,
    adjustment_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'Active',
    replaces_adjustment_id INT UNIQUE,
    correction_reason TEXT,
    FOREIGN KEY (fee_assignment_id) REFERENCES fee_assignments (fee_assignment_id),
    FOREIGN KEY (approved_by) REFERENCES users (user_id),
    FOREIGN KEY (replaces_adjustment_id) REFERENCES fee_adjustments (adjustment_id),
    CHECK (adjustment_type IN ('Scholarship', 'Discount')),
    CHECK (amount > 0 AND amount = FLOOR(amount)),
    CHECK (CHAR_LENGTH(TRIM(reason)) > 0),
    CHECK (status IN ('Active', 'Superseded')),
    CHECK ((replaces_adjustment_id IS NULL AND correction_reason IS NULL)
        OR (replaces_adjustment_id IS NOT NULL AND correction_reason IS NOT NULL
            AND CHAR_LENGTH(TRIM(correction_reason)) > 0))
) ENGINE = InnoDB;

CREATE TABLE adjustment_allocations (
    adjustment_allocation_id INT AUTO_INCREMENT PRIMARY KEY,
    adjustment_id INT NOT NULL,
    installment_id INT NOT NULL,
    allocated_amount DECIMAL(12,2) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (adjustment_id) REFERENCES fee_adjustments (adjustment_id),
    FOREIGN KEY (installment_id) REFERENCES installments (installment_id),
    CHECK (allocated_amount > 0 AND allocated_amount = FLOOR(allocated_amount))
) ENGINE = InnoDB;

CREATE TABLE audit_logs (
    audit_log_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    action VARCHAR(128) NOT NULL,
    entity_type VARCHAR(128) NOT NULL,
    entity_id INT NOT NULL,
    description TEXT NOT NULL,
    old_values JSON,
    new_values JSON,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users (user_id),
    CHECK (CHAR_LENGTH(TRIM(action)) > 0),
    CHECK (CHAR_LENGTH(TRIM(entity_type)) > 0),
    CHECK (CHAR_LENGTH(TRIM(description)) > 0)
) ENGINE = InnoDB;


```mermaid
erDiagram
    COURSES {
        int course_id PK
        string course_name UK
        int duration_months
        boolean is_active
    }

    COURSE_FEE_STRUCTURES {
        int fee_structure_id PK
        int course_id FK
        string academic_year
        int version_no "Unique together with course_id and academic_year"
        decimal total_fee "Whole NPR"
        int installment_count "Exactly 12 in Version 1"
        datetime created_at
        boolean is_active
    }

    STUDENTS {
        int student_id PK
        string registration_no UK
        string first_name
        string last_name
        blob date_of_birth "Encrypted"
        string gender
        blob phone "Encrypted"
        string email "Optional"
        blob address "Encrypted"
        string guardian_name
        blob guardian_phone "Encrypted"
        int course_id FK
        date enrollment_date
        boolean is_active
    }

    USERS {
        int user_id PK
        string username UK
        string password_hash "bcrypt"
        string role "Admin, Accountant or Student"
        int student_id FK, UK "Required for Student; empty for staff"
        boolean is_active
        boolean must_change_password
        datetime created_at
    }

    FEE_ASSIGNMENTS {
        int fee_assignment_id PK
        int student_id FK
        int fee_structure_id FK
        decimal total_fee "Copied from the selected fee structure"
        int installment_count "Copied from the structure; exactly 12 in Version 1"
        date first_due_date
        date assigned_date
        string status "Active or Cancelled; at most one Active per student and fee structure"
        int cancelled_by FK "Admin user ID; only when cancelled"
        datetime cancelled_at "Required when cancelled"
        string cancel_reason "Required when cancelled"
    }

    INSTALLMENTS {
        int installment_id PK
        int fee_assignment_id FK
        int installment_number "1 to 12; unique within each fee assignment"
        date due_date
        decimal amount_due "Original scheduled amount in whole NPR"
    }

    PAYMENTS {
        int payment_id PK
        int student_id FK
        decimal amount "Positive whole NPR"
        date payment_date "Cannot be in the future"
        string payment_method "Cash or Bank Transfer"
        string reference_number "Optional bank transaction reference"
        string receipt_number UK "System-generated"
        int recorded_by FK "Accountant user ID"
        datetime created_at
    }

    PAYMENT_ALLOCATIONS {
        int allocation_id PK
        int payment_id FK
        int installment_id FK
        decimal allocated_amount "Positive whole NPR"
        datetime created_at
    }

    PAYMENT_REVERSALS {
        int reversal_id PK
        int payment_id FK, UK "Full reversal; only once per payment"
        string reason "Required"
        int reversed_by FK "Admin or Accountant user ID"
        datetime reversal_date
    }

    FEE_ADJUSTMENTS {
        int adjustment_id PK
        int fee_assignment_id FK
        string adjustment_type "Scholarship or Discount"
        decimal amount "Positive whole NPR"
        string reason "Required"
        int approved_by FK "Admin user ID"
        datetime adjustment_date
        string status "Active or Superseded"
        int replaces_adjustment_id FK, UK "Empty unless replacing an earlier adjustment"
        string correction_reason "Required for a replacement"
    }

    ADJUSTMENT_ALLOCATIONS {
        int adjustment_allocation_id PK
        int adjustment_id FK
        int installment_id FK
        decimal allocated_amount "Positive whole NPR"
        datetime created_at
    }

    AUDIT_LOGS {
        int audit_log_id PK
        int user_id FK
        string action
        string entity_type
        int entity_id "Record ID within entity_type"
        string description
        json old_values
        json new_values
        datetime created_at
    }

    COURSES ||..o{ STUDENTS : has
    COURSES ||..o{ COURSE_FEE_STRUCTURES : defines
    COURSE_FEE_STRUCTURES ||..o{ FEE_ASSIGNMENTS : supplies
    STUDENTS ||..|{ FEE_ASSIGNMENTS : receives

    FEE_ASSIGNMENTS ||..|{ INSTALLMENTS : "generates exactly 12"
    PAYMENTS }o..|| STUDENTS : "is for"
    PAYMENTS ||..|{ PAYMENT_ALLOCATIONS : has

    FEE_ASSIGNMENTS ||..o{ FEE_ADJUSTMENTS : has
    FEE_ADJUSTMENTS |o..o| FEE_ADJUSTMENTS : replaces
    FEE_ADJUSTMENTS ||..|{ ADJUSTMENT_ALLOCATIONS : has
    INSTALLMENTS ||..o{ ADJUSTMENT_ALLOCATIONS : receives
    INSTALLMENTS ||..o{ PAYMENT_ALLOCATIONS : receives

    USERS ||..o| STUDENTS : is_account_for
    USERS ||..o{ AUDIT_LOGS : generates
    USERS ||..o{ PAYMENTS : records
    USERS |o..o{ FEE_ASSIGNMENTS : cancels
    USERS ||..o{ FEE_ADJUSTMENTS : approves
    USERS ||..o{ PAYMENT_REVERSALS : performs
    PAYMENTS ||..o| PAYMENT_REVERSALS : has
```

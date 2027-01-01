# College ERP — Software Requirements Specification

**Version:** 1.0  
**Project:** College ERP — Student Fee Accounting System  
**Operation:** Offline Desktop Application  
**Status:** Development Specification

---

# 1. Project Overview

A desktop-based College ERP system for managing student fee accounting.

The system will manage student registration, course information, fee structures, individual student fee assignments, monthly installments, payments, fee adjustments, payment reversals, receipts, reports, user accounts and audit logs.

The first version will operate offline on a single computer. The architecture should allow future deployment over a local area network (LAN), where multiple computers can connect to a central backend and MySQL database.

## 1.1 Project Scope

**In scope:**

- Student registration and management.
- Course and fee structure management.
- Student fee assignments.
- Monthly installment generation.
- Full and partial fee payments.
- Automatic and manual payment allocation.
- Scholarships and fee adjustments.
- Payment reversals and corrections.
- Payment receipts and fee statements.
- Admin, Accountant and Student dashboards.
- Reports and Excel/PDF exports.
- User authentication and role-based access control.
- In-app notifications.
- Audit logs.

**Out of scope for Version 1:**

- Attendance management.
- Examination and result management.
- Library management.
- Payroll management.
- SMS and email notifications.
- Online payment gateway integration.
- Multiple-course enrollment for a single student.

---

# 2. Technology Requirements

| Component | Technology |
|---|---|
| Desktop application | Electron.js |
| Frontend | HTML, CSS, JavaScript |
| Backend runtime | Node.js |
| Backend framework | Express.js |
| Database | MySQL |
| Database engine | InnoDB |
| API architecture | REST APIs |
| PDF generation | PDFKit |
| Excel generation | ExcelJS |
| Password hashing | bcrypt |
| Input validation | Zod |
| Testing | Node.js built-in test runner |

## 2.1 Application Architecture

The application will follow this architecture:

Electron Frontend → Node.js/Express Backend → MySQL Database

- The frontend must communicate with the backend through REST APIs.
- The frontend must never connect directly to MySQL.
- Database credentials and encryption keys must remain on the backend.
- The backend must validate all requests and enforce permissions.
- Financial operations must be executed through database transactions.

## 2.2 Deployment

**Version 1:**

- The application runs on one computer.
- Electron provides the desktop interface.
- Node.js runs the backend locally.
- MySQL runs on the same computer.
- The application must work without an internet connection.

**Future LAN extension:**

- MySQL and the backend can run on a central computer.
- Other computers can connect through the local network.
- The frontend must continue communicating with the backend rather than connecting directly to MySQL.

LAN deployment is not a mandatory feature of Version 1.

---

# 3. User Roles and Permissions

The system will have three user roles.

## 3.1 Admin

Admin has management and supervision privileges.

Permissions:

- Register, update, activate and deactivate students.
- Manage courses.
- Create and manage course fee structures.
- Assign fees to students.
- Cancel and replace eligible fee assignments.
- Approve fee adjustments.
- Correct approved fee adjustments.
- Manage Admin and Accountant user accounts.
- View student fee details.
- View all payment records.
- Reverse incorrect payments.
- View reports and dashboards.
- View audit logs.

Restrictions:

- Admin cannot record student payments.
- Admin cannot directly edit or delete payment records.
- Admin cannot permanently delete financial records.

## 3.2 Accountant

Permissions:

- View student records and fee details.
- View installments and outstanding balances.
- Record full and partial payments.
- Allocate payments automatically.
- Override payment allocation when permitted.
- Reverse incorrect payments with a reason.
- Generate payment receipts.
- Generate fee statements.
- View payment history.
- View collection and outstanding reports.

Restrictions:

- Cannot manage courses or fee structures.
- Cannot create or modify fee assignments.
- Cannot approve or correct fee adjustments.
- Cannot manage user accounts.
- Cannot modify existing payment records.

## 3.3 Student

Permissions:

- View personal profile information.
- View assigned course and fee details.
- View installment status.
- View outstanding balance.
- View personal payment history.
- Download personal payment receipts.
- View and download personal fee statements.
- View in-app due notifications.

Restrictions:

- Students can access only their own records.
- Students cannot record payments.
- Students cannot modify fee information.
- Students cannot view other students' information.
- Students cannot access audit logs.

All permissions must be enforced by the backend, not only by hiding frontend buttons.

---

# 4. Dashboards

## 4.1 Admin Dashboard

Display:

- Total number of students.
- Total active students.
- Total fees collected.
- Total outstanding dues.
- Student registration overview.
- Recent financial activities.
- Quick access to student, course, fee structure and user management.

## 4.2 Accountant Dashboard

Display:

- Today's total collection.
- Number of payments recorded today.
- Pending dues.
- Overdue installments.
- Recent payment transactions.
- Quick access to student search and payment recording.

## 4.3 Student Dashboard

Display:

- Total assigned fee.
- Total approved fee adjustments.
- Total valid payments.
- Outstanding balance.
- Installment details.
- Payment history.
- Downloadable receipts and fee statements.
- Due notifications.

Dashboard totals must exclude cancelled fee assignments, reversed payments and superseded adjustments.

---

# 5. Student Registration

Only Admin can register students.

## 5.1 Personal Information

- First name.
- Last name.
- Date of birth.
- Gender.

## 5.2 Contact Information

- Student phone number.
- Email address (optional).
- Residential address.
- Guardian full name.
- Guardian phone number.

## 5.3 Academic Information

- Unique registration number.
- Course / Program.
- Enrollment date.

## 5.4 Fee Information

During registration, Admin must select:

- Applicable course fee structure.
- First installment due date.

The system must automatically:

- Copy the standard fee into a new student fee assignment.
- Generate 12 monthly installments.
- Create the student login account.
- Generate a temporary password.

The student username must be their registration number.

The temporary password must be displayed to Admin only once and must never be stored in plaintext or written to application logs.

## 5.5 Validation Rules

- Registration number must be unique.
- Required fields cannot be empty.
- Email must have a valid format when provided.
- Student and guardian phone numbers must follow the accepted 10-digit Nepali mobile number format.
- Only active courses can be selected.
- Only active fee structures can be selected.
- The selected fee structure must belong to the selected course.
- Enrollment date and first due date must be valid dates.
- The assigned fee must satisfy the fee validation rules.

## 5.6 Registration Transaction

Student registration must create all the following records within a single database transaction:

1. Student record.
2. Student login account.
3. Fee assignment.
4. Twelve installment records.
5. Audit log entry.

If any operation fails, the entire transaction must be rolled back.

This prevents incomplete registration records.

---

# 6. Course Management

## 6.1 Courses Table

| Column | Purpose |
|---|---|
| course_id | Primary key |
| course_name | Unique course name |
| duration_months | Course duration in months |
| is_active | Whether the course is currently offered |

## 6.2 Design Rules

- `course_id` is the primary key.
- Course names must be unique.
- A course can have multiple students.
- Each student belongs to exactly one course.
- A course can have multiple fee structures.
- Deactivated courses cannot be selected for new student registrations or fee structures.
- Existing student records and historical fee assignments must remain valid when a course is deactivated.
- Courses must not be permanently deleted if historical records reference them.

---

# 7. Course Fee Structures

Course fee structures define the standard fee for a particular course and academic year.

## 7.1 Course Fee Structures Table

| Column | Purpose |
|---|---|
| fee_structure_id | Primary key |
| course_id | Foreign key referencing courses |
| academic_year | Academic year for which the fee applies |
| version_no | Version of the fee structure |
| total_fee | Standard total fee |
| installment_count | Number of installments |
| created_at | Date and time of creation |
| is_active | Whether the structure is available for new assignments |

## 7.2 Design Rules

- Each fee structure belongs to one course.
- A course can have multiple fee structures.
- A course can have multiple fee structures for different academic years.
- Multiple versions may exist for the same course and academic year.
- The combination of `course_id`, `academic_year` and `version_no` must be unique.
- Installment count is exactly 12 in Version 1.
- Only active fee structures can be used for new assignments.
- Once a fee structure has been used, its historical values must be preserved.
- Changes to a fee structure must create a new version or new fee structure record.
- Existing student fee assignments must not change automatically when a fee structure changes.
- Inactive fee structures must remain available for historical reference.

---

# 8. Student Fee Assignments

A fee assignment represents the standard fee assigned to an individual student.

## 8.1 Fee Assignments Table

| Column | Purpose |
|---|---|
| fee_assignment_id | Primary key |
| student_id | Foreign key referencing students |
| fee_structure_id | Foreign key referencing course_fee_structures |
| total_fee | Historical copy of the assigned total fee |
| installment_count | Historical copy of installment count |
| first_due_date | First installment due date |
| assigned_date | Date the fee was assigned |
| status | Active or Cancelled |
| cancelled_by | Admin who cancelled the assignment |
| cancelled_at | Cancellation date and time |
| cancel_reason | Reason for cancellation |

## 8.2 Design Rules

- Each fee assignment belongs to exactly one student.
- Each fee assignment references one course fee structure.
- A student can have multiple fee assignments over time.
- At most one Active fee assignment is allowed for the same student and fee structure.
- Fee assignment values must be copied from the selected fee structure.
- Changes to the original fee structure must not modify existing assignments.
- The student's course must match the course of the selected fee structure.
- Previous fee assignments must be preserved.

## 8.3 Fee Assignment Cancellation and Replacement

An Admin can cancel and replace a fee assignment only when it has no valid payment allocations.

Rules:

- Cancellation requires a reason.
- Cancellation must record the Admin user, date and time.
- The old assignment must be marked Cancelled, not deleted.
- Cancelled assignments must be excluded from outstanding balance calculations, due notifications and active fee reports.
- Cancellation and replacement must occur within a single database transaction.
- A replacement assignment must be created as a new record.
- If a valid payment exists, the assignment cannot be cancelled through this process. Any fee reduction must use a fee adjustment instead.

---

# 9. Installment Generation

Each Active fee assignment must generate exactly 12 monthly installments.

## 9.1 Installments Table

| Column | Purpose |
|---|---|
| installment_id | Primary key |
| fee_assignment_id | Foreign key referencing fee_assignments |
| installment_number | Sequence number from 1 to 12 |
| due_date | Installment payment deadline |
| amount_due | Original installment amount |

## 9.2 Installment Calculation

The installment calculation must use whole rupees.

The original course fee and assigned fee must each be positive whole rupees.
All 12 installments are generated even if rounding gives some a zero original amount. Scholarships reduce outstanding
balances through adjustments, not by changing the original amounts.

Formula:

- First 11 installments = `FLOOR(total_fee / 12)`
- Final installment = `total_fee - (first_installment × 11)`

Example:

Total assigned fee = NPR 100,000.

- Installment 1–11 = NPR 8,333 each.
- Installment 12 = NPR 8,337.

The sum of all 12 installments must exactly equal the assigned fee.

## 9.3 Due Date Generation

- Admin selects the first installment due date.
- Remaining installments are generated monthly.
- If the original due-date day does not exist in a month, use the last day of that month.
- Subsequent months must return to the original due-date day when possible.

Example:

If the first due date is January 31:

- February: February's last day.
- March: March 31.
- April: April 30.

## 9.4 Design Rules

- Each installment belongs to one fee assignment.
- Each fee assignment generates exactly 12 installments.
- Installment numbers must be unique within an assignment.
- Every installment has its own due date and original amount.
- Installment amounts must total exactly the assigned fee.
- Unpaid balances remain associated with their original installments.
- Installment amounts must never be modified because of payments or fee adjustments.

---

# 10. Balance and Status Calculation

Outstanding balance must be calculated rather than manually edited.

## 10.1 Outstanding Balance

For each installment:

`Outstanding = Amount Due - Valid Payment Allocations - Active Adjustment Allocations`

Where:

- A payment allocation is valid if its payment has not been reversed.
- An adjustment allocation is valid if its adjustment has Active status.
- Cancelled fee assignments are excluded from the calculation.

## 10.2 Payment Status

Payment status must be calculated automatically.

| Condition | Status |
|---|---|
| Outstanding equals a positive original amount due | Unpaid |
| Outstanding is greater than zero but less than original amount due | Partially Paid |
| Outstanding equals zero | Fully Paid |

An installment can become Fully Paid through payment, adjustment or a combination of both.

## 10.3 Due Status

Due status is separate from payment status.

| Condition | Status |
|---|---|
| Due date is in the future | Upcoming |
| Due date is today | Due Today |
| Due date has passed and outstanding is greater than zero | Overdue |

A Fully Paid installment does not need an active due status.

---

# 11. Payments

Only Accountants can record student payments.

## 11.1 Payments Table

| Column | Purpose |
|---|---|
| payment_id | Primary key |
| student_id | Foreign key referencing students |
| amount | Total amount received |
| payment_date | Date payment was received |
| payment_method | Cash or bank transfer |
| reference_number | Optional bank transaction reference |
| receipt_number | Unique receipt number |
| recorded_by | Accountant who recorded the payment |
| created_at | Date and time the record was created |

## 11.2 Payment Rules

- Full and partial payments are allowed.
- Payment amount must be greater than zero.
- Payment amount must be in whole rupees in Version 1.
- Payment date cannot be in the future.
- Payment methods are Cash and Bank Transfer.
- Bank transfer reference number is optional.
- Each payment must have a unique system-generated receipt number.
- Payments must belong to the correct student.
- Payments must be allocated to that student's installments only.
- Payments cannot exceed the student's eligible outstanding balance.
- Advance payments are not allowed.
- Payments cannot be directly edited or permanently deleted.

## 11.3 Automatic Allocation

The system must automatically allocate payments using the oldest-due-first method.

The allocation process must:

1. Find eligible installments belonging to the student.
2. Sort them by due date, oldest first.
3. Calculate each installment's remaining balance.
4. Allocate the payment until the full amount is allocated.
5. Continue to the next eligible installment if money remains.

## 11.4 Manual Allocation Override

Accountants can override automatic allocation.

Rules:

- Only due or overdue installments are eligible.
- Installments must belong to the same student.
- Allocation cannot exceed the installment's remaining balance.
- Total allocations must exactly equal the payment amount.
- The system must reject invalid allocation attempts.

## 11.5 Backdated Payment Allocation

If an Accountant records a payment with a past payment date:

- Allocation eligibility must be evaluated using the payment date.
- An installment cannot receive payment for a date earlier than its due date.
- The system must calculate the remaining balance using valid records according to the payment date.
- Payment history must retain the actual payment date and the date the record was entered.

## 11.6 Payment Transaction

Payment creation and allocation must happen within one database transaction.

The transaction must:

1. Lock the relevant installment records.
2. Recalculate eligible outstanding balances.
3. Validate the payment amount.
4. Create the payment record.
5. Create payment allocation records.
6. Verify that total allocations equal the payment amount.
7. Create an audit log entry.
8. Commit the transaction.

If any step fails, all changes must be rolled back.

---

# 12. Payment Allocations

## 12.1 Payment Allocations Table

| Column | Purpose |
|---|---|
| allocation_id | Primary key |
| payment_id | Foreign key referencing payments |
| installment_id | Foreign key referencing installments |
| allocated_amount | Amount allocated to the installment |
| created_at | Date and time allocation was created |

## 12.2 Design Rules

- Each allocation belongs to one payment.
- Each allocation belongs to one installment.
- One payment can have multiple allocations.
- One installment can receive allocations from multiple payments.
- Allocated amount must be greater than zero.
- Total allocations for a payment must equal its payment amount.
- An installment cannot receive more than its remaining balance.
- Payment allocation records must be preserved.
- Reversed payments and their allocations must be excluded from valid balance calculations.
- Allocation validation must be performed inside a database transaction.
- Installment rows must be locked during financial allocation to prevent concurrent over-allocation.

---

# 13. Payment Reversals

Both Admin and Accountant can reverse an incorrect payment.

## 13.1 Payment Reversals Table

| Column | Purpose |
|---|---|
| reversal_id | Primary key |
| payment_id | Unique foreign key referencing payments |
| reason | Reason for reversing the payment |
| reversed_by | User who performed the reversal |
| reversal_date | Date and time of reversal |

## 13.2 Reversal Rules

- Only full payment reversals are supported in Version 1.
- A payment can be reversed only once.
- Every reversal requires a reason.
- Original payment records must never be modified or deleted.
- Original payment allocation records must never be deleted or modified.
- A reversal must create a separate reversal record.
- Reversed payments must not contribute to installment balances or collection totals.
- Associated allocations must be excluded from valid allocation calculations after reversal.
- Original receipts must be marked as REVERSED.
- A corrected payment must be recorded as a new payment with a new receipt number.
- Every reversal must be recorded in the audit log.

## 13.3 Reversal Transaction

Payment reversal and its audit log entry must occur in one database transaction.

The system must verify that the payment has not already been reversed.

---

# 14. Fee Adjustments and Scholarships

Fee adjustments reduce the amount payable by a student. They are not payments.

Examples:

- Scholarships.
- Discounts.
- Approved fee reductions.

Only Admin can approve fee adjustments.

## 14.1 Fee Adjustments Table

| Column | Purpose |
|---|---|
| adjustment_id | Primary key |
| fee_assignment_id | Foreign key referencing fee_assignments |
| adjustment_type | Scholarship or Discount |
| amount | Adjustment amount |
| reason | Reason for the adjustment |
| approved_by | Admin who approved the adjustment |
| adjustment_date | Date and time of adjustment |
| status | Active or Superseded |
| replaces_adjustment_id | Optional reference to the adjustment being replaced |
| correction_reason | Reason for correction, when applicable |

## 14.2 Adjustment Rules

- Each adjustment belongs to exactly one fee assignment.
- Adjustment amount must be greater than zero.
- Adjustment amount cannot exceed the remaining outstanding balance of the fee assignment.
- Every adjustment requires Admin approval.
- Adjustments reduce the amount payable; they do not modify payments.
- Adjustments are allocated to the oldest outstanding installments first.
- Upcoming installments can receive adjustments.
- Original fee assignments and installment amounts must remain unchanged.
- Original payments and payment allocations must remain unchanged.
- Approved adjustments must not be permanently deleted.
- Only Admin can correct an approved adjustment.

For Version 1, adjustment creation and approval occur together in one Admin operation. A separate pending approval workflow is not required.

## 14.3 Adjustment Allocation

An adjustment must be allocated across installments using the oldest-outstanding-installment-first rule.

Total adjustment allocations must equal the approved adjustment amount.

An adjustment allocation cannot exceed the installment's remaining balance at the time of allocation.

## 14.4 Adjustment Correction

An approved adjustment must never be directly overwritten or deleted.

When an Admin corrects an adjustment:

1. Require a correction reason.
2. Mark the original adjustment as Superseded.
3. Preserve its original amount.
4. Preserve all its original allocation records.
5. Create a new adjustment containing the corrected amount.
6. Link the new adjustment to the original adjustment using `replaces_adjustment_id`.
7. Allocate the new adjustment using the oldest-outstanding-installment-first rule.
8. Record the old amount, new amount, reason, Admin user ID and correction date in the audit log.

The new adjustment must be allocated using balances that exclude the Superseded adjustment.

Only Active adjustments and their allocations count toward outstanding balance calculations.

The original adjustment's allocation records must remain unchanged for historical auditing.

The correction and new allocation process must occur within one database transaction. If any operation fails, all changes must be rolled back.

An adjustment must not be replaced more than once.

---

# 15. Adjustment Allocations

## 15.1 Adjustment Allocations Table

| Column | Purpose |
|---|---|
| adjustment_allocation_id | Primary key |
| adjustment_id | Foreign key referencing fee_adjustments |
| installment_id | Foreign key referencing installments |
| allocated_amount | Amount of adjustment applied to the installment |
| created_at | Date and time allocation was created |

## 15.2 Design Rules

- Each adjustment allocation belongs to one fee adjustment.
- Each adjustment allocation belongs to one installment.
- One adjustment can be allocated across multiple installments.
- One installment can receive allocations from multiple adjustments.
- Allocated amount must be greater than zero.
- Total allocations must equal the adjustment amount.
- An adjustment allocation must reference an installment belonging to the same fee assignment as the adjustment.
- Adjustment allocation records must be preserved for financial history.
- Superseded adjustment allocations must not contribute to current balances.

---

# 16. User Accounts and Authentication

## 16.1 Users Table

| Column | Purpose |
|---|---|
| user_id | Primary key |
| username | Unique login username |
| password_hash | Hashed user password |
| role | Admin, Accountant or Student |
| student_id | Optional unique foreign key referencing students |
| is_active | Whether the account is active |
| must_change_password | Whether a temporary password must be changed |
| created_at | Account creation date and time |

## 16.2 Account Rules

- Every user must have a unique username.
- Passwords must be stored as bcrypt hashes.
- Plaintext passwords must never be stored.
- Student accounts must be created automatically during student registration.
- Student username must equal registration number.
- Each student can have at most one login account.
- Admin and Accountant accounts are created by Admin.
- Admin and Accountant accounts must not reference a student record.
- The `student_id` column must be UNIQUE.
- The `student_id` column can be NULL for Admin and Accountant accounts.
- Every user must have exactly one role.
- Inactive users cannot log in.
- Inactive students cannot log in.
- Deactivating a student must also deactivate the associated student login account in the same transaction.
- Deactivated accounts must remain in the database.

## 16.3 Temporary Password Rules

- Student accounts receive a randomly generated temporary password.
- The temporary password is displayed to Admin only once.
- Only the password hash is stored.
- The `must_change_password` flag must be set when a temporary password is issued.
- Users must change their temporary password before accessing their normal dashboard.
- Passwords must not be recorded in audit logs.

## 16.4 Session Rules

- Authentication must be required for protected APIs.
- Sessions must expire.
- Logout must invalidate the current session.
- Inactive accounts must not be allowed to continue accessing protected resources.
- Role permissions must be checked on the backend for every protected operation.

---

# 17. Student Records

## 17.1 Students Table

| Column | Purpose |
|---|---|
| student_id | Primary key |
| registration_no | Unique registration number |
| first_name | Student first name |
| last_name | Student last name |
| date_of_birth | Encrypted date of birth |
| gender | Gender |
| phone | Encrypted phone number |
| email | Optional email address |
| address | Encrypted residential address |
| guardian_name | Guardian full name |
| guardian_phone | Encrypted guardian phone number |
| course_id | Foreign key referencing courses |
| enrollment_date | Enrollment date |
| is_active | Student active status |

## 17.2 Design Rules

- `student_id` is the primary key.
- Registration number must be unique.
- Each student belongs to one course.
- A student can have multiple fee assignments over time.
- Students must not be permanently deleted through the application.
- Deactivated students remain in the database.
- Deactivation must preserve financial history.
- Deactivated students must not log in.
- Existing payments, fee assignments, installments and audit records must remain accessible to authorized staff.

---

# 18. Audit Logs

Important operations must be recorded automatically.

## 18.1 Audit Logs Table

| Column | Purpose |
|---|---|
| audit_log_id | Primary key |
| user_id | Foreign key referencing users |
| action | Action performed |
| entity_type | Type of affected record |
| entity_id | ID of affected record |
| description | Human-readable action details |
| old_values | Previous values in structured JSON format |
| new_values | New values in structured JSON format |
| created_at | Date and time of action |

## 18.2 Actions to Record

- Student registration.
- Student update.
- Student activation and deactivation.
- Course creation, update and deactivation.
- Fee structure creation and version changes.
- Fee assignment creation.
- Fee assignment cancellation and replacement.
- Payment creation.
- Payment reversal.
- Fee adjustment approval.
- Fee adjustment correction.
- User creation, activation, deactivation and password reset.

## 18.3 Design Rules

- Every audit entry must identify the user who performed the action.
- Important actions must be logged automatically.
- Financial actions and their audit records must be saved in the same transaction.
- Old and new values must be preserved for important corrections.
- Audit logs must not be permanently deleted through the application.
- Audit log entries must not be editable by ordinary users.
- Students must not be allowed to view audit logs.
- Admin must be able to review audit logs.
- Audit records must not contain passwords, encryption keys or other authentication secrets.

Application-level audit logs are intended to preserve a reliable history of actions. Direct database administrator access is outside the normal application permission model.

---

# 19. Reports and Exports

The system must generate the following reports.

## 19.1 Student Report

Includes:

- Student registration number.
- Student name.
- Course.
- Enrollment date.
- Active status.
- Assigned fee.
- Total adjustments.
- Total valid payments.
- Outstanding balance.

## 19.2 Fee Collection Report

Includes:

- Receipt number.
- Student registration number.
- Student name.
- Payment date.
- Payment method.
- Payment amount.
- Recorded by.
- Reversal status.

Reversed payments must be identifiable and excluded from valid collection totals.

## 19.3 Outstanding Dues Report

Includes:

- Student registration number.
- Student name.
- Course.
- Installment number.
- Due date.
- Original installment amount.
- Valid payment allocations.
- Active adjustment allocations.
- Outstanding balance.
- Due status.

## 19.4 Payment Transaction Report

Includes:

- Payment details.
- Payment allocations.
- Payment method.
- Receipt number.
- Reversal information.
- Accountant who recorded the payment.

## 19.5 Export Formats

All required reports must support:

- PDF export.
- Excel export.

Reports must respect role permissions and must not expose another student's private information to Student users.

---

# 20. Receipts and Fee Statements

## 20.1 Payment Receipt

A payment receipt is proof that the institution received money.

It must include:

- Institution name.
- Receipt number.
- Student registration number.
- Student name.
- Payment date.
- Payment method.
- Amount received.
- Installments covered.
- Accountant who recorded the payment.
- Reversal status, where applicable.

Reversed receipts must clearly display **REVERSED**.

Students can download only their own receipts.

## 20.2 Fee Statement / Invoice

The fee statement must show the financial position of a student's fee assignment.

It must include:

- Student details.
- Course details.
- Academic year.
- Assigned total fee.
- Installment schedule.
- Approved fee adjustments.
- Valid payment allocations.
- Outstanding balances.
- Overall outstanding amount.

A fee statement is an account statement, not automatically a legally compliant tax invoice. Any statutory tax invoice requirements must be specified separately if the institution requires them.

---

# 21. Notifications

Version 1 supports in-app notifications only.

## 21.1 Due Notifications

- Students must be able to see their upcoming and overdue installments.
- Notifications must identify the relevant installment and due date.
- Paid installments must not generate outstanding-due notifications.
- Cancelled fee assignments must not generate notifications.
- Notifications must be based on current valid payment and adjustment allocations.

Since Version 1 operates offline, due notifications can be calculated when the application is opened or when the relevant dashboard is refreshed.

## 21.2 Future Extensions

- SMS notifications.
- Email notifications.
- Automated external notification services.

These are not required for Version 1.

---

# 22. REST API Requirements

The backend must expose REST APIs for:

- Authentication.
- User management.
- Student management.
- Course management.
- Course fee structures.
- Fee assignments.
- Installments.
- Payments.
- Payment allocations.
- Payment reversals.
- Fee adjustments.
- Adjustment allocations.
- Dashboards.
- Reports.
- Receipts and fee statements.
- Audit logs.
- Notifications.

## 22.1 API Rules

- Protected endpoints must require authentication.
- Backend authorization must enforce user roles.
- Student endpoints must restrict access to the authenticated student's own records.
- All request data must be validated.
- SQL queries must use parameterized statements.
- Financial operations must use database transactions.
- APIs must return appropriate HTTP status codes and useful error messages.
- Internal database errors and secrets must not be exposed to clients.

---

# 23. Security Requirements

## 23.1 Password Security

- Passwords must be hashed using bcrypt.
- Plaintext passwords must never be stored.
- Passwords must never be included in audit logs.
- Temporary passwords must be changed before normal dashboard access.

## 23.2 Data Encryption

The following personal information must be encrypted in the database:

- Date of birth.
- Student phone number.
- Residential address.
- Guardian phone number.

AES-256-GCM must be used for authenticated encryption.

The encrypted data must include the required initialization vector and authentication tag.

Email and guardian name may remain plaintext in Version 1 unless a later privacy requirement requires their encryption.

The backend must decrypt information only when an authorized operation requires it.

Encrypted personal information must not be exposed directly to unauthorized users.

## 23.3 Encryption Key Management

- Encryption keys must not be stored in source code.
- Encryption keys must not be stored in the MySQL database.
- Encryption keys must not be exposed to the frontend.
- Database credentials must not be committed to source control.
- Environment configuration must be excluded from public source control.
- An example environment file may contain placeholder values only.

## 23.4 Database Security

- Use parameterized SQL queries.
- Enforce foreign keys and database constraints.
- Use appropriate database permissions.
- Never expose database credentials to the frontend.
- Validate and authorize every financial operation on the backend.

## 23.5 Offline Security Limitation

Version 1 runs on a local computer. Encryption and access control protect application data against unauthorized application-level access, but they cannot guarantee protection against a person with unrestricted administrator access to the operating system and database files.

---

# 24. Database Integrity and Transactions

The MySQL database must use the InnoDB storage engine.

## 24.1 Money Storage

- Financial amounts must use `DECIMAL(12,2)` in MySQL.
- Version 1 fee, payment and adjustment amounts must be whole rupees.
- Backend validation must reject fractional-rupee amounts.
- Floating-point types must never be used for financial calculations.

## 24.2 Database Constraints

The database must enforce, where applicable:

- Primary keys.
- Foreign keys.
- Unique constraints.
- NOT NULL constraints.
- CHECK constraints.
- Appropriate indexes.

Business rules involving multiple records must also be validated by the backend inside transactions.

## 24.3 Required Transaction Operations

The following operations must use database transactions with rollback:

1. Student registration.
2. Fee assignment creation.
3. Fee assignment cancellation and replacement.
4. Payment recording and allocation.
5. Payment reversal.
6. Fee adjustment approval and allocation.
7. Fee adjustment correction and reallocation.
8. Student deactivation and associated login deactivation.

## 24.4 Concurrency and Data Integrity

- Financial operations must lock relevant installment records before calculating outstanding balances.
- The system must prevent two concurrent operations from allocating more than the available balance.
- Payment allocation totals must equal the original payment amount.
- Adjustment allocation totals must equal the approved adjustment amount.
- Allocations must not exceed the installment's remaining balance.
- Audit log entries for financial operations must be part of the same transaction.
- If an operation fails, its database changes must be rolled back.

## 24.5 Historical Data

The application must never permanently delete:

- Student records.
- User records.
- Fee assignments.
- Installments.
- Payments.
- Payment allocations.
- Payment reversals.
- Approved fee adjustments.
- Adjustment allocations.
- Audit logs.

Corrections must use the appropriate reversal, cancellation or supersession process.

---

# 25. Date and Calendar Rules

- MySQL DATE and DATETIME values must be stored using the Gregorian calendar (AD).
- Date calculations and installment generation must use AD dates.
- Version 1 forms and reports may display AD dates.
- BS calendar display and conversion can be added as a future extension.
- The application must use a consistent local date and time configuration.
- Payment dates cannot be in the future.
- Audit timestamps must record when actions actually occurred.

---

# 26. Database Relationships

The following relationships must be represented in the ER diagram and database schema.

1. One course can have multiple students. Each student belongs to one course.
2. One course can have multiple fee structures.
3. One fee structure can be used by multiple fee assignments.
4. One student can have multiple fee assignments over time.
5. One fee assignment can have multiple installments.
6. One student can have multiple payments.
7. One payment can have multiple payment allocations.
8. One installment can receive multiple payment allocations.
9. One fee assignment can have multiple fee adjustments.
10. One fee adjustment can have multiple adjustment allocations.
11. One installment can receive multiple adjustment allocations.
12. One student can have at most one student login account.
13. One payment can have zero or one payment reversal.
14. One user can record multiple payments.
15. One user can perform multiple payment reversals.
16. One user can approve multiple fee adjustments.
17. One user can cancel multiple fee assignments.
18. One user can generate multiple audit log entries.
19. One adjustment can be replaced by at most one newer adjustment.
20. One student belongs to one course at a time in Version 1.

---

# 27. Important Validation and Business Rules Summary

The following rules are mandatory:

1. Exactly 12 installments per fee assignment.
2. Installment amounts must total the assigned fee.
3. Only Accountants can record payments.
4. Admin and Accountants can reverse payments.
5. Students can access only their own information.
6. Payments can be full or partial.
7. No advance payments are allowed.
8. Automatic payment allocation follows oldest-due-first.
9. Manual allocation is allowed only for due or overdue installments.
10. Payment allocations must equal the payment amount.
11. Reversed payments must not count toward outstanding balances.
12. Scholarships and discounts are fee adjustments, not payments.
13. Only Admin can approve or correct fee adjustments.
14. Old adjustments and their allocation records must be preserved when corrected.
15. Cancelled fee assignments must not contribute to current balances.
16. Financial history must never be permanently deleted.
17. Financial corrections must be performed through transactions.
18. Every important financial operation must create an audit log entry.
19. Database balances must be calculated from valid allocations, not manually overwritten.
20. Backend authorization and validation are mandatory.

---

# 28. Testing Requirements

The application must include automated tests for the following areas.

## 28.1 Student Management

- Successful student registration.
- Duplicate registration number rejection.
- Invalid student data rejection.
- Student account creation.
- Student deactivation.
- Login rejection for inactive students.

## 28.2 Fee Management

- Fee structure creation and versioning.
- Fee assignment.
- Correct installment calculation.
- Correct monthly due dates.
- Cancellation and replacement of an unpaid assignment.
- Rejection of cancellation when valid payments exist.

## 28.3 Payment Management

- Full payment.
- Partial payment.
- Multiple installment allocation.
- Oldest-due-first allocation.
- Manual allocation override.
- Overpayment rejection.
- Future payment date rejection.
- Backdated payment allocation.
- Concurrent payment allocation.
- Full payment reversal.
- Reversal of an already reversed payment rejection.

## 28.4 Fee Adjustments

- Adjustment approval.
- Oldest-outstanding-first adjustment allocation.
- Adjustment exceeding outstanding balance rejection.
- Adjustment correction.
- Preservation of old adjustment records.
- Preservation of old adjustment allocations.
- Correct replacement allocation.
- Rejection of duplicate replacement.

## 28.5 Security and Authorization

- Admin permissions.
- Accountant permissions.
- Student permissions.
- Student access to another student's records rejection.
- Temporary password change enforcement.
- Inactive user login rejection.
- Unauthorized API request rejection.

## 28.6 Transaction Testing

Test that database rollback works correctly when:

- Student registration fails midway.
- Payment allocation fails.
- Payment reversal fails.
- Adjustment approval fails.
- Adjustment correction fails.
- Fee assignment replacement fails.

A failed financial operation must not leave partially created or inconsistent records.

---

# 29. Project Deliverables

The completed project must include:

1. Working Electron desktop application.
2. Node.js and Express backend.
3. MySQL database schema.
4. Database setup and seed scripts.
5. Student management module.
6. Course management module.
7. Fee structure and assignment module.
8. Installment generation module.
9. Payment and allocation module.
10. Payment reversal module.
11. Fee adjustment module.
12. Admin, Accountant and Student dashboards.
13. PDF receipts and fee statements.
14. PDF and Excel reports.
15. In-app notifications.
16. Authentication and authorization.
17. Audit logging.
18. Entity Relationship Diagram (ERD).
19. Database normalization documentation (1NF, 2NF and 3NF).
20. Wireframes.
21. REST API documentation.
22. Automated tests.
23. Installation and setup guide.
24. User guide.

---

# 30. Version 1 Scope Decisions

The following decisions are fixed for Version 1:

| Topic | Decision |
|---|---|
| Application type | Offline Electron desktop application |
| Deployment | One computer |
| Future deployment | LAN-ready architecture |
| Database | MySQL with InnoDB |
| Installment count | Exactly 12 |
| Installment frequency | Monthly |
| Currency | NPR |
| Money precision | Whole rupees |
| Stored date format | Gregorian calendar (AD) |
| BS calendar | Future extension |
| Payment methods | Cash and bank transfer |
| Payment type | Full and partial |
| Advance payment | Not allowed |
| Payment reversal | Full reversal only |
| Payment allocation | Oldest-due-first |
| Manual allocation | Due or overdue installments only |
| Fee adjustments | Admin-approved |
| Adjustment correction | New replacement record; preserve original |
| Fee assignment cancellation | Allowed only without valid payments |
| Student courses | One course per student |
| Notifications | In-app only |
| SMS and email | Future extension |
| Permanent deletion of financial records | Not allowed |

---

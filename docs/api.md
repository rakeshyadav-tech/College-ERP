# College ERP — REST API Documentation

**Base URL (Version 1):** `http://127.0.0.1:3000/api`  
**Auth Mechanism:** Server-side session cookie (`college_erp.sid`, `HttpOnly`, `SameSite=Strict`, `Path=/api`, 30-minute expiry).  
**Format:** JSON for request/response bodies (PDF/XLSX binary downloads where specified).  
**Money Precision:** Whole NPR rupees (positive digit strings for write inputs, `DECIMAL(12,2)` strings in responses).  
**Dates:** Gregorian calendar (AD), `YYYY-MM-DD`.

---

## Error Responses

| Status | Meaning |
|---|---|
| `400` | Validation error (malformed JSON, invalid field format, non-whole rupee amount) |
| `401` | Unauthenticated, expired session, deactivated user/student, or invalid credentials |
| `403` | Authenticated but lacking role permission, or `mustChangePassword` is active |
| `404` | Resource not found |
| `409` | Business rule or uniqueness conflict (duplicate entry, overpayment, already reversed, etc.) |
| `500` | Unexpected backend error (internal SQL details and secrets are never exposed) |
| `503` | Missing student encryption key or unconfigured institution name |

---

## 1. Authentication & Dashboard

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Body: `{ username, password }`. Creates session; returns `{ username, role, mustChangePassword }`. |
| `POST` | `/api/auth/logout` | Any | Invalidates session and clears cookie (`204`). |
| `POST` | `/api/auth/change-password` | Session (`mustChangePassword: true`) | Body: `{ currentPassword, newPassword }`. Replaces temporary password, logs `password_changed`, ends session (`204`). |
| `GET` | `/api/dashboard` | Permanent Session | Returns `{ username, role, expiresAt }`. |
| `GET` | `/api/dashboard/summary` | Permanent Session | Role-specific KPIs: **Admin** (students, collected, outstanding, registrations/month, recent financial activities), **Accountant** (today's collection/count, pending dues, overdue installments, recent payments), **Student** (totals, active adjustments, notifications, recent payments). |

---

## 2. Courses (Admin Only)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/courses` | Lists all courses (active and inactive) ordered by name. |
| `POST` | `/api/courses` | Body: `{ courseName, durationMonths }`. Creates course + `course_created` audit entry (`201`). |
| `PATCH` | `/api/courses/:id` | Body: `{ courseName, durationMonths }` or `{ isActive: false }`. Audited update/deactivation (`204`). |

---

## 3. Course Fee Structures (Admin Only)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/fee-plans` | Lists all fee plan versions including inactive history. |
| `POST` | `/api/fee-plans` | Body: `{ courseId, academicYear, totalFee }` (`totalFee` as positive whole-rupee digit string). Automatically assigns next `version_no` with 12 installments (`201`). |
| `PATCH` | `/api/fee-plans/:id` | Body: `{ isActive: false }`. Deactivates plan version without modifying historical assignments (`204`). |

---

## 4. Students & Student Self-Service

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/students` | Admin, Accountant | Query: `q`, `status` (`active`/`inactive`/`all`), `courseId`, `limit` (≤100), `before`. Summary rows only (no PII blobs). |
| `GET` | `/api/students/:id` | Admin, Accountant | Returns full decrypted student profile (`date_of_birth`, `phone`, `address`, `guardian_phone`) and login status. |
| `POST` | `/api/students` | Admin | Registers student, creates login (`username = registrationNo`), assigns fee plan + 12 installments, logs audit entries atomically (`201`). Returns `{ studentId, username, temporaryPassword }` once. |
| `PATCH` | `/api/students/:id` | Admin | Updates mutable student details and re-encrypts PII; redacts changed encrypted fields in `audit_logs` (`204`). |
| `PATCH` | `/api/students/:id/status` | Admin | Body: `{ isActive: boolean }`. Activates/deactivates student **and** linked login account in one transaction (`204`). |
| `GET` | `/api/students/:id/assignments` | Admin, Accountant | Lists fee assignments (active & cancelled) for a student. |
| `GET` | `/api/students/:studentId/statement/:assignmentId` | Admin, Accountant | Downloads student fee statement PDF. |
| `GET` | `/api/me/profile` | Student | Returns authenticated student's own decrypted profile. |
| `GET` | `/api/me/fees` | Student | Returns totals and 12-installment schedules with `outstanding`, `payment_status`, and `due_status`. |
| `GET` | `/api/me/notifications` | Student | Returns in-app due notifications (`Overdue` → `Due Today` → `Upcoming`), excluding paid installments and cancelled assignments. |
| `GET` | `/api/me/statement/:assignmentId` | Student | Downloads own fee statement PDF (`404` if not owned). |

---

## 5. Fee Management (Admin Only)

| Method | Endpoint | Body / Purpose |
|---|---|---|
| `POST` | `/api/fee-management/lookup` | `{ registrationNo }`. Returns active assignments with live balances, adjustments history, and eligible active fee plans for the student's course. |
| `POST` | `/api/fee-management/assign` | `{ registrationNo, planId, firstDueDate }`. Creates a new active assignment with 12 installments (`201`). |
| `POST` | `/api/fee-management/replace` | `{ registrationNo, assignmentId, planId, firstDueDate, reason }`. Cancels unpaid assignment and creates replacement in one transaction (`201`). Fails `409` if valid payments exist. |
| `POST` | `/api/fee-management/approve` | `{ registrationNo, assignmentId, adjustmentType, amount, reason }`. Approves `Scholarship` or `Discount`, allocating oldest-outstanding-first including upcoming installments (`201`). |
| `POST` | `/api/fee-management/correct` | Approval fields + `{ adjustmentId, correctionReason }`. Marks original `Superseded` (preserving history & allocations), inserts replacement, reallocates atomically (`201`). |

---

## 6. Payments, Reversals & Receipts

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/payments/preview` | Accountant | Body: `{ registrationNo, paymentDate }`. Returns eligible installments and maximum payable total on that date without modifying data. |
| `POST` | `/api/payments` | Accountant | Body: `{ registrationNo, amount, paymentDate, paymentMethod, referenceNumber?, allocations? }`. Locks installments, allocates oldest-due-first (or validates manual split), creates receipt & audit entry atomically (`201`). |
| `GET` | `/api/payments/history` | All permanent roles | Query: `registrationNo?` (staff only), `before?`. Returns up to 25 records + `next` cursor. Students see only their own. |
| `GET` | `/api/payments/:id/receipt` | All permanent roles | Downloads PDFKit payment receipt (marked **REVERSED** if reversed). Students can download only their own. |
| `POST` | `/api/payments/:id/reverse` | Admin, Accountant | Body: `{ reason }`. Full once-only reversal preserving original payment & allocations (`204`). |

---

## 7. User Management (Admin Only)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/users` | Query: `role?`, `status?`, `q?`. Lists accounts without `password_hash`. |
| `POST` | `/api/users` | Body: `{ username, role: 'Admin' \| 'Accountant' }`. Creates staff account with one-time temporary password (`201`). |
| `POST` | `/api/accountants` | Legacy shorthand: `{ username }`. Creates Accountant account with one-time temporary password (`201`). |
| `PATCH` | `/api/users/:id/status` | Body: `{ isActive: boolean }`. Staff only; blocks self-deactivation and deactivating the last active Admin (`204`). |
| `POST` | `/api/users/:id/reset-password` | Issues new temporary password and sets `must_change_password = TRUE`. Blocks self-reset (`200`). |

---

## 8. Reports & Exports (Admin & Accountant)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/reports/students` | Admin only. Student financial summary report. |
| `GET` | `/api/reports/fee-collection` | Payments report with reversal status and valid collection total. |
| `GET` | `/api/reports/outstanding-dues` | Unpaid/partially paid installments with due status. |
| `GET` | `/api/reports/payment-transactions` | Admin only. Detailed payments with allocation summaries and reversal details. |

All reports support `format=json|pdf|xlsx` (default `json`) and `registrationNo`. Only students supports `status` (`active`/`inactive`/`all`). Students and outstanding dues support `courseId`. Inclusive `fromDate` and `toDate` apply to payment dates for collections and transactions, and due dates for outstanding dues. Unsupported filters and inverted date ranges return 400. Disallowed roles receive 403 for every format.

---

## 9. Audit Logs (Admin Only, Read-Only)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/audit-logs` | Query: `action?`, `entityType?`, `entityId?`, `userId?`, `fromDate?`, `toDate?`, `limit?` (≤100), `before?`. Returns `{ logs, next }`. No edit or delete endpoints exist. |

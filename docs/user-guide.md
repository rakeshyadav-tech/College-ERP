# College ERP — User Guide

Welcome to the **College ERP Student Fee Accounting System** (Version 1 — Offline Desktop Application).

---

## Signing In & First-Time Password Change

1. Launch the backend and the **College ERP** desktop window.
2. Enter your **ERP username** and **ERP password** (do **not** enter MySQL database credentials).
3. If you were given a **temporary password** (for a newly created Student, Accountant, or Admin, or after a password reset), you will be prompted to replace it before accessing the dashboard:
   - Enter the temporary password, choose a different permanent password (max 72 bytes), confirm, and click **Save new password**.
   - Sign in again with your new permanent password.
4. Sessions expire automatically after **30 minutes**. Click **Sign out** in the bottom-left sidebar when finished.

---

## Admin Guide

### Overview
Displays total students, active students, total fees collected (excluding reversed payments), total outstanding dues (excluding cancelled assignments and superseded adjustments), monthly registrations, and the 10 most recent financial activities.

### Courses & Fee Plans
- **Add / Edit / Deactivate Course:** Enter a unique course name and duration in months. Deactivating a course hides it from new registrations and new fee plans while preserving all historical student records.
- **Create / Version Fee Plan:** Select an active course, enter the academic year (e.g. `2026/27`) and total fee in **whole NPR**. Each save creates the next version (`v1`, `v2`, …) with 12 installments. Existing student assignments never change automatically when a new version is added.
- **Deactivate Fee Plan:** Click **Deactivate** on an older version to prevent new assignments while preserving existing ones.

### Register Student
1. Fill in personal, contact (10-digit Nepali mobile format starting with `96`, `97`, or `98`), guardian, enrollment date, course/fee plan, and first installment due date.
2. Submit to atomically create the student profile, login account (`username = registration number`), fee assignment, 12 monthly installments, and audit logs.
3. **Copy and share the one-time temporary password privately**, then click **Dismiss credentials**. It cannot be shown again.

### Students
- Search by registration number or name and filter by Active/Inactive status.
- Click **View** to see decrypted personal details, download **Fee statement PDF** files, edit contact/personal info, or **Deactivate/Activate** the student (which simultaneously deactivates/activates their login account).

### Manage Fees
Look up a student by registration number to:
- **Assign a new fee plan:** Assign another active plan for the student's course (generates 12 installments).
- **Approve a scholarship or discount:** Enter the full positive whole-NPR amount and reason. Allocated oldest-outstanding-first (including upcoming installments).
- **Correct an approved adjustment:** Select an active adjustment, enter the **full corrected amount** (not the difference), and provide a correction reason. The original adjustment and its allocations remain preserved as `Superseded`.
- **Cancel and replace assignment:** Allowed **only** if the assignment has no valid (non-reversed) payment allocations. Select a new active plan, first due date, and cancellation reason.

### Payment History, Reports, User Accounts & Audit Logs
- **Payment History:** Search payments, download PDF receipts, and reverse incorrect payments with a mandatory reason (Admin cannot record new payments).
- **Reports & Exports:** Preview any of the 4 reports in a table, or export to **PDF** or **Excel (.xlsx)**.
- **User Accounts:** Create Admin/Accountant accounts (temp password shown once), activate/deactivate staff (last active Admin and your own account cannot be deactivated), and reset passwords for other users.
- **Audit Logs:** Filter read-only system logs by action, entity type, or date range to inspect who performed each change and view `old_values`/`new_values`.

---

## Accountant Guide

### Today Overview
Shows today's collection by payment date and the payment count by entry date. A payment received yesterday and entered today increases today's count but not today's collection. Both exclude reversals. The dashboard also shows pending dues, overdue installments and the 10 most recent payment transactions.

### Record Payment
1. Enter the **student registration number**, **amount received** (whole NPR, no decimals), and **date received** (cannot be in the future).
2. Click **Check payable installments** to preview which installments are eligible on that date (advance payments are not allowed).
3. Leave **Choose installments manually** unchecked for automatic **oldest-due-first** allocation, OR check it and enter per-installment amounts that total exactly the amount received.
4. Choose **Cash** or **Bank Transfer** (optional reference number), click **Record payment**, and confirm.
5. Share the generated receipt number and download the PDF from **Payment History**.

### Payment History, Students & Reports
- **Payment History:** Search by student or browse all payments, download PDF receipts, and reverse incorrect full payments with a reason (reversals cannot be undone; record corrected payments as new payments).
- **Students:** Search and view student details and download fee statement PDFs (read-only).
- **Reports & Exports:** View and export Fee Collection (payment dates) and Outstanding Dues (due dates) to PDF or Excel. Both accept an optional registration number and inclusive date range. Only Admin can run the Student and Payment Transaction reports. In Excel, long allocation lists continue on additional rows with the same receipt number and no repeated payment amount.

---

## Student Guide

### Overview
Displays your total assigned fee, approved adjustments, valid payments, outstanding balance, **Due notifications** (Overdue → Due Today → Upcoming), and **Approved fee adjustments**. Paid installments never generate notifications.

### My Fees & Profile
- View your personal profile details.
- Review your 12-installment schedule with live payment status (`Unpaid`, `Partially Paid`, `Fully Paid`) and due status (`Upcoming`, `Due Today`, `Overdue`).
- Click **Download fee statement PDF** next to any assignment heading to save your account statement.

### My Payments
- View your personal payment history and download PDF receipts (reversed receipts clearly display **REVERSED**). You can access only your own records.

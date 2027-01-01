# First ERP Admin

Use this once, after [the database schema](../database/schema.sql) is installed on local MySQL. From a terminal in this directory (Node.js 22.18 or newer), run:

```sh
npm ci
npm run setup:admin
```

Dependency installation needs access to the packages; the setup command itself works offline. It connects to `college_erp` on `127.0.0.1:3306`. Enter the MySQL credentials at the private prompts, then choose a separate ERP username and password. Use a long, unique password; bcrypt accepts at most 72 UTF-8 bytes.

The local operator creates the first Admin because no ERP user exists to approve that operation. Setup saves a bcrypt hash, not the password. It records the creation in the audit log under the newly created user ID, explicitly identifying local setup as the source. Both rows are saved together, or neither is saved. The password is chosen by the operator, not issued as a temporary password.

An existing Admin, including an inactive one, blocks another bootstrap. This command is not a password reset. To verify the account in Workbench without displaying its hash, run:

```sql
SELECT username, role, is_active FROM college_erp.users WHERE role = 'Admin';
```

## Check an ERP login

From the project root, run `npm --prefix backend start` and enter the **MySQL**
credentials. Leave that terminal open. In a second terminal at the project
root, run `npm --prefix backend run check:login` and enter the **ERP** credentials.
Try again with a wrong password to verify rejection. Stop the server with Ctrl+C.

`POST /api/auth/login` on `127.0.0.1:3000` accepts JSON with `username` and
`password`. An active account with a matching password receives HTTP 200 with
`username`, `role`, and `mustChangePassword`. Invalid credentials and inactive
accounts receive 401; malformed credentials receive 400. A student must also
have an active student profile. Successful login creates a server-side session;
the terminal check does not retain its cookie.

## Desktop login window

Start the backend as above. From the project root, run `npm --prefix frontend ci`
once to install Electron, then `npm --prefix frontend start` in a second terminal.
The window loads the form from the local Express server. Submit your ERP
credentials (never your MySQL password). The welcome screen shows the account
and role from `GET /api/dashboard`. Refresh retains the session. A temporary
password blocks dashboard access and opens a form to replace it. The session-only
`POST /api/auth/change-password` accepts `currentPassword` and `newPassword`.
It verifies the temporary password, saves a different bcrypt hash, clears the
temporary flag and records the change without credentials in the audit log.
After success (204), sign in again with the new password. An ordinary Admin
login does not need this step. Financial dashboards and issuing temporary
passwords during student registration are separate workflows.

## Student fee schedule

After signing in with a permanent password, a Student sees **My fees**.
`GET /api/me/fees` uses the session's user ID, not a caller-supplied student ID.
It returns totals and installment schedules for active assignments. Remaining
amounts subtract valid payment allocations and active adjustment allocations.
No new tables or migrations are required.

## Create an Accountant

On the Admin dashboard, enter an unused login name under **Create Accountant**.
`POST /api/accountants` accepts only `username` and requires an active Admin
session with a permanent password. The backend sets the role, leaves the student
link empty, and saves the bcrypt hash and creation audit entry in one transaction.
The response shows the temporary password once. Hand it to the Accountant privately
before dismissing it. They must replace it and sign in again to open their dashboard.

## Record a payment

For Admin fee reductions and corrections, see **Manage student fees** below.

Only a signed-in Accountant with a permanent password can use **Record payment**.
`POST /api/payments` takes `registrationNo`, `amount` (positive whole NPR as a
digit string), `paymentDate` (YYYY-MM-DD), `paymentMethod` (`Cash` or `Bank
Transfer`), and optional `referenceNumber`. The response contains the unique
receipt number and oldest-due-first split. A future date, advance payment or
overpayment is rejected. Backdated allocations are capped by both the balance
on the received date and the balance still available now. Payment, allocations
and audit log commit together. No schema migration is required.

Use **Check payable installments** before recording: `POST /api/payments/preview`
accepts `registrationNo` and `paymentDate` and returns eligible installments and
the total without writing anything. Leave manual selection off for oldest-first
allocation, or supply `allocations: [{installmentId, amount}]` with the payment.
Each amount is a positive whole-rupee digit string. The sum must equal the amount
received. Availability is checked again when saving; a preview does not reserve funds.

Under **Payment history and receipts**, staff can search by student or browse
all payments. Students see only their own. `GET /api/payments/history` returns
up to 25 records and a `next` cursor for the `before` query parameter. Staff
may also pass `registrationNo`. `GET /api/payments/:id/receipt` generates a
downloadable PDF from current records. The backend asks for the institution
name at startup unless `ERP_INSTITUTION_NAME` is set. Run `npm ci` in the
backend directory after this update to install PDFKit. On Ubuntu, Devanagari
names use the system Noto Sans Devanagari font (`fonts-noto-core`).

Admin or Accountant can enter a reason and confirm **Reverse full payment**
(`POST /api/payments/:id/reverse`, JSON `{reason}`). This records a separate
reversal and audit entry, does not delete the payment or its allocations, and
restores its balance contribution. Newly downloaded copies of that receipt
show REVERSED; a previously saved PDF cannot be changed remotely. Record any
corrected payment as a new payment. If a submission outcome is unclear, check
history before retrying. The optional MySQL tests for these workflows also use
`pdftotext` from `poppler-utils` to check the actual receipt text.

Sessions expire 30 minutes from login. The loopback-only server keeps sessions
in memory, so a backend restart signs everyone out. The local HTTP cookie is
HTTP-only, SameSite=Strict, and scoped to `/api`; this configuration is not
intended for LAN deployment. Each dashboard request rechecks account and
student status in MySQL. Sign out uses `POST /api/auth/logout` to invalidate
the server-side session as well as clear the cookie.

## Manage student fees

Sign in as Admin, find the student by registration number under **Manage student fees**, and select an active assignment. The list shows its original fee and current balance.

- **Approve** a scholarship or discount to reduce the balance without recording a payment. Enter a reason and the full positive amount in whole NPR. It is split across the oldest outstanding installments first, including future installments.
- **Correct** an active adjustment by selecting it, entering the full corrected amount (not the difference), and explaining the correction. The original amount and allocations remain in history as superseded. Only the replacement affects the current balance.
- **Cancel and replace** an assignment only if it has no non-reversed payment allocations. Select an active plan for the same course, a first due date and a cancellation reason. The replacement gets twelve new installments; old installments and adjustments stay with the cancelled assignment and do not transfer to the new one.

Each change and its audit entries commit together. Look up the student again to verify the result before attempting another change. No migration is needed. The Admin-only JSON endpoints are `POST /api/fee-management/lookup` (`registrationNo`), `/replace` (`registrationNo`, `assignmentId`, `planId`, `firstDueDate`, `reason`), `/approve` (`registrationNo`, `assignmentId`, `adjustmentType`, `amount`, `reason`), and `/correct` (all approval fields plus `adjustmentId`, `correctionReason`). IDs are numbers; amounts are whole-rupee digit strings. To run the financial integration test, point `ERP_TEST_MYSQL_SOCKET` at a private disposable MySQL 8 test server and run `node --test test/fee-management.test.js` from the backend directory. It creates its own uniquely named schema.

## Admin courses

The Admin dashboard lists active and inactive courses by name (`GET /api/courses`).
Enter a unique name and a positive whole number of months to add an active course
(`POST /api/courses`, JSON fields `courseName` and `durationMonths`). Creation and
its audit entry are saved together. Duplicate names return 409; invalid input
returns 400. Edit a course with **Edit** and **Save changes**, or choose
**Deactivate** and confirm. `PATCH /api/courses/:id` accepts either
`{courseName, durationMonths}` or `{isActive: false}`. Changes are audited;
deactivation preserves the course ID and existing links. All course routes require an active Admin session without a pending
password change. No database migration is needed.

## Admin course fee plans

Select an active course on the dashboard, enter the academic year and total
fee in whole NPR, and save. `POST /api/fee-plans` accepts `courseId` (integer),
`academicYear` (text), and `totalFee` (a string of 1–10 digits). Each save
adds the next version for that course/year with 12 installments on the plan.
It does not generate student installments, change previous versions or
deactivate them. `GET /api/fee-plans` lists all saved versions, including history.
Both routes require the same permanent Admin session as course management.

## Student registration

Before the first registration on a new installation, run
`npm --prefix backend run setup:student-key` from the project root. This
creates a private 32-byte key outside the project in
`$XDG_CONFIG_HOME/college-erp/student-data.key` (normally
`~/.config/college-erp/student-data.key`). Back it up securely separately
from MySQL. Never replace a lost key with a new one to read existing records;
restore the original. The script refuses to overwrite an existing key.
Encrypted fields contain a 12-byte IV, 16-byte authentication tag, then ciphertext.

For existing databases apply the
[positive-fee migration](../database/migrations/002-positive-original-fee.sql)
once in Workbench, whether or not migration 001 was applied. Do not run 001 now.
Check for zero original fees first: a positive-fee constraint cannot be installed
over those rows. Review them rather than rewriting financial history. Fresh
installations using the current schema already have the checks. Installments
may be zero; payments and fee adjustments must still be positive.

An Admin selects an eligible course/plan version and submits the registration
form (`POST /api/students`). Login creation, assignment, 12 monthly installments,
and auditing succeed together. Share the temporary password privately, then
dismiss it; it cannot be retrieved by refreshing. A full scholarship will be
recorded as a separate adjustment, not as a zero original fee.

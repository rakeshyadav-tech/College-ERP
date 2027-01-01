# College ERP — Desktop UI Wireframes

These wireframes reflect the implemented Electron desktop interface (`1280×820` default window, `960×640` minimum).

---

## 1. Login Screen (Unauthenticated)

```text
+----------------------------------------------------------------------+
|                                                                      |
|                   +------------------------------+                   |
|                   | COLLEGE ERP · FEE ACCOUNTING |                   |
|                   | Sign in                      |                   |
|                   | Use your ERP account...      |                   |
|                   |                              |                   |
|                   | ERP username                 |                   |
|                   | [__________________________] |                   |
|                   | ERP password                 |                   |
|                   | [__________________________] |                   |
|                   | [         Sign in          ] |                   |
|                   |                              |                   |
|                   | <status / error message>     |                   |
|                   +------------------------------+                   |
|                                                                      |
+----------------------------------------------------------------------+
```

---

## 2. Forced Temporary Password Change

Displayed immediately after signing in with a temporary password (`mustChangePassword = true`). Dashboard navigation is blocked until completed.

```text
+----------------------------------------------------------------------+
|                   +------------------------------+                   |
|                   | Change temporary password    |                   |
|                   | Current temporary password   |                   |
|                   | [__________________________] |                   |
|                   | New ERP password             |                   |
|                   | [__________________________] |                   |
|                   | Confirm new password         |                   |
|                   | [__________________________] |                   |
|                   | [    Save new password     ] |                   |
|                   | [         Sign out         ] |                   |
|                   +------------------------------+                   |
+----------------------------------------------------------------------+
```

---

## 3. Admin Workspace Shell

```text
+----------------------+-----------------------------------------------+
| College ERP          | ADMIN DASHBOARD                               |
| Admin · <username>   | Signed in as <username>.                      |
|----------------------|-----------------------------------------------|
| > Overview           | +------------+ +------------+ +-------------+ |
|   Courses & Plans    | | Total Stu. | | Active Stu.| | Collected   | |
|   Register Student   | +------------+ +------------+ +-------------+ |
|   Students           | +------------+ +----------------------------+ |
|   Manage Fees        | | Outstanding| | Registrations by Month     | |
|   Payment History    | +------------+ +----------------------------+ |
|   Reports & Exports  |                                               |
|   User Accounts      | Recent Financial Activities                   |
|   Audit Logs         | --------------------------------------------- |
|                      | [timestamp · action · user · description]     |
|                      | [timestamp · action · user · description]     |
|----------------------|                                               |
| [     Sign out     ] |                                               |
+----------------------+-----------------------------------------------+
```

### Admin Tab Views
- **Courses & Fee Plans:** Two stacked panels — Add/Edit/Deactivate Courses, and Create/Version/Deactivate 12-installment Fee Plans.
- **Register Student:** Multi-column grid form (personal, contact, guardian, course/plan, first due date) with one-time yellow credentials alert banner after submission.
- **Students:** Search & status filter → list → expandable profile card with decrypted PII, **Fee statements** PDF links, **Edit** form, and **Activate/Deactivate student + login** button.
- **Manage Fees:** Student lookup → **Assign new fee plan** form + **Approve scholarship/discount**, **Correct adjustment**, or **Cancel & replace assignment** workflow with confirmation dialog.
- **Payment History:** Search by student reg no. → paginated payments list → **Download PDF receipt** & **Reverse full payment** (with required reason).
- **Reports & Exports:** Report type + date/reg/status filters → **View report** (scrollable data table), **Download PDF**, **Download Excel**.
- **User Accounts:** Create Admin/Accountant (one-time temp password), filter list, **Reset password**, **Activate/Deactivate** staff.
- **Audit Logs:** Read-only filterable & paginated history displaying `old_values` and `new_values`.

---

## 4. Accountant Workspace Shell

```text
+----------------------+-----------------------------------------------+
| College ERP          | ACCOUNTANT DASHBOARD                          |
| Accountant · <user>  | Signed in as <username>.                      |
|----------------------|-----------------------------------------------|
| > Today Overview     | +-------------+ +-------------+ +-----------+ |
|   Record Payment     | | Today Coll. | | Payments    | | Pending   | |
|   Payment History    | |             | | Today       | | Dues      | |
|   Students           | +-------------+ +-------------+ +-----------+ |
|   Reports & Exports  | +-------------------------------------------+ |
|                      | | Overdue Installments (count & amount)     | |
|                      | +-------------------------------------------+ |
|                      | Recent Payment Transactions                   |
|----------------------| [date · student · amount · receipt · status]  |
| [     Sign out     ] |                                               |
+----------------------+-----------------------------------------------+
```

- **Record Payment:** Reg no. + amount + date → **Check payable installments** → optional manual split checkboxes/inputs → payment method & bank reference → **Record payment** → shows receipt number & allocation split.
- **Students:** Read-only search, decrypted profile view, and fee statement PDF downloads (edit/deactivate hidden).

---

## 5. Student Workspace Shell

```text
+----------------------+-----------------------------------------------+
| College ERP          | STUDENT DASHBOARD                             |
| Student · <reg_no>   | Signed in as <reg_no>.                        |
|----------------------|-----------------------------------------------|
| > Overview           | +----------+ +-------------+ +--------------+ |
|   My Fees & Profile  | | Assigned | | Adjustments | | Valid Paid   | |
|   My Payments        | +----------+ +-------------+ +--------------+ |
|                      | +-------------------------------------------+ |
|                      | | Outstanding Balance                       | |
|                      | +-------------------------------------------+ |
|                      | Due Notifications (Overdue -> Due -> Upcoming)|
|                      | Approved Fee Adjustments (Active only)        |
|----------------------|                                               |
| [     Sign out     ] |                                               |
+----------------------+-----------------------------------------------+
```

- **My Fees & Profile:** Decrypted personal profile, green summary bar, assignment heading with **Download fee statement PDF**, and numbered 12-installment schedule showing `(Payment Status · Due Status)`.
- **My Payments:** Personal payment history with **Download PDF receipt** (reversal controls hidden).

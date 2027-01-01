# College ERP — Student Fee Accounting System

An offline-first **Electron + Node.js/Express + MySQL 8 (InnoDB)** desktop application for college student fee accounting.

## Key Features

- **Role-Based Access Control:** Admin, Accountant, and Student roles enforced on the backend with session cookies, bcrypt password hashing, and forced first-login password changes.
- **Encrypted Student PII:** Date of birth, phone number, residential address, and guardian phone encrypted at rest using **AES-256-GCM** with an external key file.
- **Courses & Versioned Fee Plans:** 12-installment whole-NPR plans with version history, deactivation, and exact remainder rounding on installment #12.
- **Student Lifecycle & Registration:** Single-transaction registration creating student profile, login account (`username = registration number`), fee assignment, 12 monthly installments, and audit logs. Search, decrypt view, edit, and synchronized activation/deactivation.
- **Payments, Allocations & Reversals:** Accountant-only payments with date preview, automatic oldest-due-first or manual split allocation, backdated checks, row-locked transactions, PDFKit receipts (`REVERSED` watermark when reversed), and once-only full reversals.
- **Fee Adjustments & Corrections:** Admin-approved scholarships/discounts and superseding corrections preserving historical allocations and balances.
- **Dashboards, Notifications & Reports:** Role-specific KPI overviews, live payment/due statuses, in-app due notifications, Fee Statement PDFs, and 4 filterable reports exported to **PDF** and **Excel (.xlsx)**.
- **Immutable Audit Logs:** Automatic transactional logging with a read-only Admin viewer.

## Quick Start (new installations only)

Follow the [setup guide](docs/setup-guide.md) for the dedicated MySQL account and required permissions. Existing users should start the backend and frontend only; do not recreate the schema, key or Admin account.

```sh
# 1. Install dependencies
npm --prefix backend ci
npm --prefix frontend ci

# 2. Load the schema and follow setup guide step 2 to create the application user
mysql -u root -p < database/schema.sql

# 3. Generate AES-256-GCM student encryption key (once)
npm --prefix backend run setup:student-key

# 4. Create the first Admin account (once)
npm --prefix backend run setup:admin

# 5. (Optional) Seed sample demo data
npm --prefix backend run seed:demo

# 6. Start backend (Terminal 1) and desktop app (Terminal 2)
npm --prefix backend start
npm --prefix frontend start
```

Run tests:

```sh
npm --prefix backend test
# Include integration, concurrency, export and rollback tests (requires pdftotext):
ERP_TEST_MYSQL_SOCKET=/path/to/isolated-mysqld.sock npm --prefix backend test
```

## Documentation

- [Software Requirements Specification](docs/requirements.md)
- [Installation & Setup Guide](docs/setup-guide.md)
- [User Guide (Admin, Accountant & Student)](docs/user-guide.md)
- [REST API Reference](docs/api.md)
- [Desktop UI Wireframes](docs/wireframes.md)
- [Entity Relationship Diagram (ERD)](docs/ERD.md)
- [Database Normalization (1NF–3NF)](docs/normalization.md)
- [Environment Template](.env.example)

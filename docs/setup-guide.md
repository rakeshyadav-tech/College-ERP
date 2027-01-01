# College ERP — Installation & Setup Guide

## Prerequisites

- **Operating System:** Linux (Ubuntu/Debian recommended; Windows/macOS supported with Node.js + MySQL 8).
- **Node.js:** `22.18` or newer.
- **MySQL:** `8.0.16` or newer (InnoDB and enforced CHECK constraints).
- **System Fonts (Linux, optional for Devanagari PDF names):** `fonts-noto-core` (`/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf`).
- **Optional test tool:** `poppler-utils` (`pdftotext`) for PDF receipt integration tests.

---

## 1. Install Dependencies

From the project root:

```sh
npm --prefix backend ci
npm --prefix frontend ci
```

*(Note: Dependency installation requires internet access once. After installation, the application runs completely offline.)*

---

## 2. Set Up MySQL Database

1. **Fresh installations only:** start MySQL 8 and create the schema using [database/schema.sql](../database/schema.sql). Existing installations should skip directly to the upgrade note in step 3 below.

```sh
mysql -u root -p < database/schema.sql
```

2. Create a dedicated MySQL user for the application (do not use `root` for daily operation):

```sql
CREATE USER 'erp_dev'@'127.0.0.1' IDENTIFIED BY 'choose-a-strong-mysql-password';
GRANT SELECT, INSERT, UPDATE ON college_erp.* TO 'erp_dev'@'127.0.0.1';
FLUSH PRIVILEGES;
```

*(Note: `DELETE` privilege is intentionally omitted because financial records and audit logs are never permanently deleted.)*

3. **Existing installations only:** If upgrading an older database created before the positive-original-fee rule, apply [database/migrations/002-positive-original-fee.sql](../database/migrations/002-positive-original-fee.sql) once after confirming no existing plan/assignment has a zero `total_fee`.

---

## 3. Generate the Student Data Encryption Key

Required before registering students or running the demo seed:

```sh
npm --prefix backend run setup:student-key
```

This creates a private 32-byte AES-256-GCM key outside the repository at:

```text
~/.config/college-erp/student-data.key
```

> **Important:** Back up this key separately from MySQL backups. Losing it makes encrypted student PII (`date_of_birth`, `phone`, `address`, `guardian_phone`) unreadable. The script refuses to overwrite an existing key.

---

## 4. Create the First Admin Account

```sh
npm --prefix backend run setup:admin
```

- Enter your **MySQL** credentials at the private prompts.
- Choose a separate **ERP Admin** username and strong password (max 72 UTF-8 bytes for bcrypt).
- This bootstrap command works only once (when no Admin exists) and creates the initial `user_created` audit entry inside one transaction.

---

## 5. (Optional) Seed Demo Data

For evaluation or testing on a fresh database (after step 3 and step 4):

```sh
npm --prefix backend run seed:demo
```

This atomically adds:
- 2 demo courses (`BSc CSIT (Demo)`, `BBA (Demo)`) and 2026/27 fee plans (`100,000` and `120,000` NPR).
- 1 demo Accountant (`demo_accountant`).
- 2 demo Students (`DEMO-CSIT-001`, `DEMO-BBA-001`) with AES-256-GCM encrypted PII and 12 monthly installments each.
- 1 sample merit scholarship adjustment (NPR `10,000`).
- 1 sample cash payment (NPR `15,000`) with receipt.

All generated temporary passwords are printed **once** in the terminal. Users must change them on first login.

---

## 6. Configure Environment (Optional)

See [.env.example](../.env.example) for placeholder variables. You can set `ERP_INSTITUTION_NAME` in your shell to avoid typing the institution name at startup:

```sh
ERP_INSTITUTION_NAME="Demo College" npm --prefix backend start
```

---

## 7. Run the Application

1. **Terminal 1 — Start backend** (bound to `127.0.0.1:3000`):

```sh
npm --prefix backend start
```

Enter your MySQL username/password and institution name when prompted.

2. **Terminal 2 — Launch Electron desktop app:**

```sh
npm --prefix frontend start
```

3. Sign in using your **ERP account** credentials (never your MySQL password).

---

## 8. Run Automated Tests

Unit and route tests (no MySQL required):

```sh
npm --prefix backend test
```

Full suite including MySQL 8 integration, concurrency, and rollback tests:

```sh
ERP_TEST_MYSQL_SOCKET=/path/to/isolated-mysqld.sock npm --prefix backend test
```

---

## 9. Backups & Troubleshooting

- **Backups:** Back up both `mysqldump college_erp` **and** `~/.config/college-erp/student-data.key` regularly to separate secure locations.
- **"Cannot open College ERP":** Make sure the backend terminal is running on `http://127.0.0.1:3000` before launching Electron.
- **"Student data key missing":** Restore `~/.config/college-erp/student-data.key` from backup, or run `npm --prefix backend run setup:student-key` on a fresh installation.
- **Sessions lost on restart:** Expected in Version 1 (sessions are held in memory with a 30-minute timeout).
- **Future LAN Deployment:** The frontend communicates exclusively over REST APIs with the Express backend. To deploy on a LAN later, configure HTTPS, persistent session storage, and a central host address rather than exposing MySQL directly.

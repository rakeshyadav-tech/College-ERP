import express from 'express';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { installmentAmounts, dueStatus } from './fee-schedule.js';
import { writeMixedText, collectPdfBuffer } from './pdf-utils.js';

const dateStr = z.iso.date().refine(v => v >= '1000-01-01');
const positiveId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(n => n <= 2147483647);
const reportQuery = z.object({
  format: z.enum(['json', 'pdf', 'xlsx']).optional(),
  fromDate: dateStr.optional(),
  toDate: dateStr.optional(),
  courseId: positiveId.optional(),
  status: z.enum(['active', 'inactive', 'all']).optional(),
  registrationNo: z.string().trim().min(1).max(255).optional()
}).strict();

function toPaisa(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  if (!match) return 0n;
  const [, sign, whole, frac = ''] = match;
  const amount = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return sign === '-' ? -amount : amount;
}

function formatNPR(paisa) {
  const sign = paisa < 0n ? '-' : '';
  const abs = paisa < 0n ? -paisa : paisa;
  return `${sign}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, '0')}`;
}

async function queryStudentReport(db, filters) {
  const conditions = [];
  const params = [];
  if (filters.status === 'active') conditions.push('s.is_active = TRUE');
  else if (filters.status === 'inactive') conditions.push('s.is_active = FALSE');
  if (filters.courseId) { conditions.push('s.course_id = ?'); params.push(filters.courseId); }
  if (filters.registrationNo) { conditions.push('s.registration_no = ?'); params.push(filters.registrationNo); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await db.execute(
    `SELECT s.registration_no, CONCAT(s.first_name, ' ', s.last_name) AS student_name,
            c.course_name, DATE_FORMAT(s.enrollment_date, '%Y-%m-%d') AS enrollment_date,
            CASE WHEN s.is_active THEN 'Active' ELSE 'Inactive' END AS active_status,
            COALESCE(fee.assigned_fee, 0) AS assigned_fee,
            COALESCE(fee.total_adjustments, 0) AS total_adjustments,
            COALESCE(fee.total_valid_payments, 0) AS total_valid_payments,
            COALESCE(fee.outstanding_balance, 0) AS outstanding_balance
     FROM students s
     JOIN courses c ON c.course_id = s.course_id
     LEFT JOIN (
       SELECT a.student_id,
              SUM(i.amount_due) AS assigned_fee,
              SUM(i.adjusted) AS total_adjustments,
              SUM(i.paid) AS total_valid_payments,
              SUM(i.amount_due - i.paid - i.adjusted) AS outstanding_balance
       FROM (
         SELECT i.fee_assignment_id, i.amount_due, ${installmentAmounts}
         FROM installments i
         JOIN fee_assignments a ON a.fee_assignment_id = i.fee_assignment_id
         WHERE a.status = 'Active'
       ) i
       JOIN fee_assignments a ON a.fee_assignment_id = i.fee_assignment_id
       GROUP BY a.student_id
     ) fee ON fee.student_id = s.student_id
     ${where}
     ORDER BY s.registration_no`,
    params
  );
  const totalOutstanding = formatNPR(rows.reduce((s, r) => s + toPaisa(r.outstanding_balance), 0n));
  return {
    title: 'Student Report',
    columns: [
      { key: 'registration_no', label: 'Reg No' },
      { key: 'student_name', label: 'Student Name' },
      { key: 'course_name', label: 'Course' },
      { key: 'enrollment_date', label: 'Enrolled' },
      { key: 'active_status', label: 'Status' },
      { key: 'assigned_fee', label: 'Assigned Fee (NPR)' },
      { key: 'total_adjustments', label: 'Adjustments (NPR)' },
      { key: 'total_valid_payments', label: 'Valid Payments (NPR)' },
      { key: 'outstanding_balance', label: 'Outstanding (NPR)' }
    ],
    rows,
    summary: { studentCount: rows.length, totalOutstanding }
  };
}

async function queryFeeCollectionReport(db, filters) {
  const conditions = [];
  const params = [];
  if (filters.fromDate) { conditions.push('p.payment_date >= ?'); params.push(filters.fromDate); }
  if (filters.toDate) { conditions.push('p.payment_date <= ?'); params.push(filters.toDate); }
  if (filters.registrationNo) { conditions.push('s.registration_no = ?'); params.push(filters.registrationNo); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await db.execute(
    `SELECT p.receipt_number, s.registration_no, CONCAT(s.first_name, ' ', s.last_name) AS student_name,
            DATE_FORMAT(p.payment_date, '%Y-%m-%d') AS payment_date,
            p.payment_method, p.amount AS payment_amount,
            u.username AS recorded_by,
            CASE WHEN r.reversal_id IS NULL THEN 'Valid' ELSE 'REVERSED' END AS reversal_status
     FROM payments p
     JOIN students s ON s.student_id = p.student_id
     JOIN users u ON u.user_id = p.recorded_by
     LEFT JOIN payment_reversals r ON r.payment_id = p.payment_id
     ${where}
     ORDER BY p.payment_date DESC, p.payment_id DESC`,
    params
  );
  const validRows = rows.filter(r => r.reversal_status === 'Valid');
  const validCollectionTotal = formatNPR(validRows.reduce((s, r) => s + toPaisa(r.payment_amount), 0n));
  return {
    title: 'Fee Collection Report',
    columns: [
      { key: 'receipt_number', label: 'Receipt No' },
      { key: 'registration_no', label: 'Reg No' },
      { key: 'student_name', label: 'Student Name' },
      { key: 'payment_date', label: 'Payment Date' },
      { key: 'payment_method', label: 'Method' },
      { key: 'payment_amount', label: 'Amount (NPR)' },
      { key: 'recorded_by', label: 'Recorded By' },
      { key: 'reversal_status', label: 'Status' }
    ],
    rows,
    summary: {
      totalCount: rows.length,
      validCount: validRows.length,
      reversedCount: rows.length - validRows.length,
      validCollectionTotal
    }
  };
}

async function queryOutstandingDuesReport(db, filters) {
  const conditions = ["a.status = 'Active'"];
  const params = [];
  if (filters.courseId) { conditions.push('s.course_id = ?'); params.push(filters.courseId); }
  if (filters.registrationNo) { conditions.push('s.registration_no = ?'); params.push(filters.registrationNo); }
  if (filters.fromDate) { conditions.push('i.due_date >= ?'); params.push(filters.fromDate); }
  if (filters.toDate) { conditions.push('i.due_date <= ?'); params.push(filters.toDate); }
  const [raw] = await db.execute(
    `SELECT s.registration_no, CONCAT(s.first_name, ' ', s.last_name) AS student_name,
            c.course_name, i.installment_number,
            DATE_FORMAT(i.due_date, '%Y-%m-%d') AS due_date,
            DATE_FORMAT(CURRENT_DATE, '%Y-%m-%d') AS today,
            i.amount_due, ${installmentAmounts}
     FROM installments i
     JOIN fee_assignments a ON a.fee_assignment_id = i.fee_assignment_id
     JOIN students s ON s.student_id = a.student_id
     JOIN courses c ON c.course_id = s.course_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY i.due_date, s.registration_no, i.installment_number`,
    params
  );
  const rows = [];
  let totalOutstanding = 0n;
  for (const r of raw) {
    const outPaisa = toPaisa(r.amount_due) - toPaisa(r.paid) - toPaisa(r.adjusted);
    if (outPaisa <= 0n) continue;
    totalOutstanding += outPaisa;
    const outstanding = formatNPR(outPaisa);
    rows.push({
      registration_no: r.registration_no,
      student_name: r.student_name,
      course_name: r.course_name,
      installment_number: r.installment_number,
      due_date: r.due_date,
      amount_due: String(r.amount_due),
      valid_payment_allocations: String(r.paid),
      active_adjustment_allocations: String(r.adjusted),
      outstanding_balance: outstanding,
      due_status: dueStatus(r.due_date, outstanding, r.today)
    });
  }
  return {
    title: 'Outstanding Dues Report',
    columns: [
      { key: 'registration_no', label: 'Reg No' },
      { key: 'student_name', label: 'Student Name' },
      { key: 'course_name', label: 'Course' },
      { key: 'installment_number', label: 'Inst #' },
      { key: 'due_date', label: 'Due Date' },
      { key: 'amount_due', label: 'Original (NPR)' },
      { key: 'valid_payment_allocations', label: 'Paid (NPR)' },
      { key: 'active_adjustment_allocations', label: 'Adjusted (NPR)' },
      { key: 'outstanding_balance', label: 'Outstanding (NPR)' },
      { key: 'due_status', label: 'Due Status' }
    ],
    rows,
    summary: { dueInstallmentCount: rows.length, totalOutstanding: formatNPR(totalOutstanding) }
  };
}

async function queryPaymentTransactionsReport(db, filters) {
  const conditions = [];
  const params = [];
  if (filters.fromDate) { conditions.push('p.payment_date >= ?'); params.push(filters.fromDate); }
  if (filters.toDate) { conditions.push('p.payment_date <= ?'); params.push(filters.toDate); }
  if (filters.registrationNo) { conditions.push('s.registration_no = ?'); params.push(filters.registrationNo); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [details] = await db.execute(
    `SELECT p.payment_id, p.receipt_number, s.registration_no,
            CONCAT(s.first_name, ' ', s.last_name) AS student_name,
            DATE_FORMAT(p.payment_date, '%Y-%m-%d') AS payment_date,
            p.payment_method, COALESCE(p.reference_number, '') AS reference_number,
            p.amount AS payment_amount,
            u.username AS recorded_by,
            CASE WHEN r.reversal_id IS NULL THEN 'Valid' ELSE 'REVERSED' END AS reversal_status,
            COALESCE(r.reason, '') AS reversal_reason,
            COALESCE(DATE_FORMAT(r.reversal_date, '%Y-%m-%d %H:%i:%s'), '') AS reversal_date,
            COALESCE(ru.username, '') AS reversed_by,
            i.fee_assignment_id, i.installment_number, pa.allocated_amount
     FROM payments p
     JOIN students s ON s.student_id = p.student_id
     JOIN users u ON u.user_id = p.recorded_by
     LEFT JOIN payment_reversals r ON r.payment_id = p.payment_id
     LEFT JOIN users ru ON ru.user_id = r.reversed_by
     LEFT JOIN payment_allocations pa ON pa.payment_id = p.payment_id
     LEFT JOIN installments i ON i.installment_id = pa.installment_id
     ${where}
     ORDER BY p.payment_id DESC, i.fee_assignment_id, i.installment_number`,
    params
  );
  // Group ordered rows without MySQL's GROUP_CONCAT length limit. Count each payment once.
  const rows = [];
  for (const { fee_assignment_id, installment_number, allocated_amount, ...payment } of details) {
    if (rows.at(-1)?.payment_id !== payment.payment_id) rows.push({ ...payment, allocations: '' });
    if (allocated_amount === null) continue;
    const row = rows.at(-1);
    if (row.allocations) row.allocations += '; ';
    row.allocations += `A${fee_assignment_id}-I${installment_number}: NPR ${allocated_amount}`;
  }
  const validTotal = formatNPR(
    rows.filter(r => r.reversal_status === 'Valid').reduce((s, r) => s + toPaisa(r.payment_amount), 0n)
  );
  return {
    title: 'Payment Transaction Report',
    columns: [
      { key: 'receipt_number', label: 'Receipt No' },
      { key: 'registration_no', label: 'Reg No' },
      { key: 'student_name', label: 'Student Name' },
      { key: 'payment_date', label: 'Payment Date' },
      { key: 'payment_method', label: 'Method' },
      { key: 'reference_number', label: 'Reference' },
      { key: 'payment_amount', label: 'Amount (NPR)' },
      { key: 'allocations', label: 'Allocations' },
      { key: 'recorded_by', label: 'Recorded By' },
      { key: 'reversal_status', label: 'Status' },
      { key: 'reversal_reason', label: 'Reversal Reason' },
      { key: 'reversal_date', label: 'Reversal Date' },
      { key: 'reversed_by', label: 'Reversed By' }
    ],
    rows,
    summary: { transactionCount: rows.length, validTotal }
  };
}

export async function renderReportPdf(institution, report) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, info: { Title: report.title } });
  const output = collectPdfBuffer(doc);
  doc.fontSize(16);
  writeMixedText(doc, institution || 'College ERP');
  doc.fontSize(13).text(report.title);
  doc.fontSize(9).fillColor('#444444')
    .text(`Summary: ${Object.entries(report.summary).map(([k, v]) => `${k}=${v}`).join(' · ')}`)
    .fillColor('black').moveDown(0.5);

  const columns = report.columns.filter(c => c.key !== 'allocations');
  const headerLine = columns.map(c => c.label).join(' | ');
  doc.font('Helvetica-Bold').fontSize(8).text(headerLine).font('Helvetica');
  doc.moveDown(0.25);
  if (!report.rows.length) {
    doc.text('No records match the selected filters.');
  } else {
    for (const row of report.rows) {
      writeMixedText(doc, columns.map(c => String(row[c.key] ?? '')).join(' | '), { lineGap: 2 });
      if (row.allocations) {
        const parts = row.allocations.split('; ');
        for (let i = 0; i < parts.length; i += 4) {
          doc.text(`Allocations: ${parts.slice(i, i + 4).join('; ')}`, { indent: 10 });
        }
        doc.moveDown(0.5);
      }
    }
  }
  doc.end();
  return output;
}

export async function renderReportExcel(report) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(report.title.slice(0, 31));
  sheet.columns = report.columns.map(c => ({ header: c.label, key: c.key, width: Math.max(14, c.label.length + 4) }));
  sheet.getRow(1).font = { bold: true };
  for (const row of report.rows) {
    if (!row.allocations) {
      sheet.addRow(row);
      continue;
    }
    // Keep long splits readable and below Excel's per-cell text limit.
    const allocations = row.allocations.split('; ');
    for (let i = 0; i < allocations.length; i += 12) {
      const values = i ? { receipt_number: row.receipt_number } : row;
      const line = sheet.addRow({ ...values, allocations: allocations.slice(i, i + 12).join('\n') });
      line.getCell('allocations').alignment = { wrapText: true };
      line.height = 16 * Math.min(12, allocations.length - i);
      sheet.getColumn('allocations').width = 50;
    }
  }
  sheet.addRow({});
  sheet.addRow({ [report.columns[0].key]: `Summary: ${Object.entries(report.summary).map(([k, v]) => `${k}=${v}`).join(', ')}` });
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

const runners = {
  students: queryStudentReport,
  'fee-collection': queryFeeCollectionReport,
  'outstanding-dues': queryOutstandingDuesReport,
  'payment-transactions': queryPaymentTransactionsReport
};

export function reportRoutes(db, institution) {
  const router = express.Router();
  router.use((req, res, next) => {
    const { role, mustChangePassword } = res.locals.account;
    if (!['Admin', 'Accountant'].includes(role) || mustChangePassword) {
      return res.status(403).json({ error: 'A permanent Admin or Accountant login is required to access reports.' });
    }
    next();
  });

  router.get('/:type', async (req, res) => {
    const { type } = req.params;
    if (!Object.hasOwn(runners, type)) return res.status(404).json({ error: 'Unknown report type.' });
    if (res.locals.account.role === 'Accountant' && !['fee-collection', 'outstanding-dues'].includes(type)) {
      return res.status(403).json({ error: 'Only an Admin can access this report.' });
    }
    const parsed = reportQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid report filter.' });
    const { format = 'json', ...filters } = parsed.data;
    const { fromDate, toDate, status, courseId } = filters;
    if ((fromDate && toDate && fromDate > toDate) ||
        (type === 'students' && (fromDate || toDate)) ||
        (type !== 'students' && status) ||
        (courseId && !['students', 'outstanding-dues'].includes(type))) {
      return res.status(400).json({ error: 'Check the date range and filters for this report.' });
    }
    const report = await runners[type](db, filters);
    if (format === 'pdf') {
      const pdf = await renderReportPdf(institution, report);
      return res.attachment(`${req.params.type}-report.pdf`).send(pdf);
    }
    if (format === 'xlsx') {
      try {
        const xlsx = await renderReportExcel(report);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return res.attachment(`${req.params.type}-report.xlsx`).send(xlsx);
      } catch (error) {
        if (error.code === 'ERR_MODULE_NOT_FOUND') {
          return res.status(503).json({ error: 'Excel export requires installing exceljs in backend.' });
        }
        throw error;
      }
    }
    res.json({ type: req.params.type, ...report });
  });

  return router;
}

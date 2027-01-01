import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { installmentAmounts, classifyInstallment } from './fee-schedule.js';
import { writeMixedText, collectPdfBuffer } from './pdf-utils.js';

const positiveId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(n => n <= 2147483647);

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

async function fetchStatementData(db, assignmentId, ownerFilter) {
  const whereOwner = ownerFilter.type === 'user'
    ? 'AND a.student_id = (SELECT student_id FROM users WHERE user_id = ?)'
    : 'AND a.student_id = ?';

  const [[header]] = await db.execute(
    `SELECT a.fee_assignment_id, a.student_id, a.status, a.total_fee,
            DATE_FORMAT(a.assigned_date, '%Y-%m-%d') AS assigned_date,
            DATE_FORMAT(a.first_due_date, '%Y-%m-%d') AS first_due_date,
            s.registration_no, s.first_name, s.last_name,
            c.course_name, c.duration_months,
            f.academic_year, f.version_no,
            DATE_FORMAT(CURRENT_DATE, '%Y-%m-%d') AS today
     FROM fee_assignments a
     JOIN students s ON s.student_id = a.student_id
     JOIN course_fee_structures f ON f.fee_structure_id = a.fee_structure_id
     JOIN courses c ON c.course_id = f.course_id
     WHERE a.fee_assignment_id = ? ${whereOwner}`,
    [assignmentId, ownerFilter.id]
  );
  if (!header) return null;

  const [installmentRows] = await db.execute(
    `SELECT i.installment_id, i.installment_number,
            DATE_FORMAT(i.due_date, '%Y-%m-%d') AS due_date,
            i.amount_due,
            ${installmentAmounts}
     FROM installments i
     JOIN fee_assignments a ON a.fee_assignment_id = i.fee_assignment_id
     WHERE i.fee_assignment_id = ?
     ORDER BY i.installment_number`,
    [assignmentId]
  );

  const installments = installmentRows.map(row => {
    const outPaisa = toPaisa(row.amount_due) - toPaisa(row.paid) - toPaisa(row.adjusted);
    const outstanding = formatNPR(outPaisa);
    return {
      ...row,
      outstanding,
      ...classifyInstallment({ ...row, outstanding }, header.today)
    };
  });

  const [adjustments] = await db.execute(
    `SELECT j.adjustment_id, j.adjustment_type, j.amount, j.reason, j.status,
            DATE_FORMAT(j.adjustment_date, '%Y-%m-%d') AS adjustment_date
     FROM fee_adjustments j
     WHERE j.fee_assignment_id = ? AND j.status = 'Active'
     ORDER BY j.adjustment_id`,
    [assignmentId]
  );

  const [allocations] = await db.execute(
    `SELECT p.receipt_number, p.payment_method,
            DATE_FORMAT(p.payment_date, '%Y-%m-%d') AS payment_date,
            i.installment_number, pa.allocated_amount
     FROM payment_allocations pa
     JOIN installments i ON i.installment_id = pa.installment_id
     JOIN payments p ON p.payment_id = pa.payment_id
     WHERE i.fee_assignment_id = ?
       AND NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = p.payment_id)
     ORDER BY p.payment_date, p.payment_id, i.installment_number`,
    [assignmentId]
  );

  const totalPaid = formatNPR(installments.reduce((sum, r) => sum + toPaisa(r.paid), 0n));
  const totalAdjusted = formatNPR(installments.reduce((sum, r) => sum + toPaisa(r.adjusted), 0n));
  const totalOutstanding = formatNPR(installments.reduce((sum, r) => sum + toPaisa(r.outstanding), 0n));

  return {
    header,
    installments,
    adjustments,
    allocations,
    totals: {
      assigned: String(header.total_fee),
      adjusted: totalAdjusted,
      paid: totalPaid,
      outstanding: totalOutstanding
    }
  };
}

async function generateStatementPDF(institution, data) {
  const { header, installments, adjustments, allocations, totals } = data;
  const doc = new PDFDocument({
    size: 'A4', margin: 42,
    info: { Title: `Fee Statement - ${header.registration_no} - Assignment ${header.fee_assignment_id}` }
  });
  const output = collectPdfBuffer(doc);

  doc.fontSize(18);
  writeMixedText(doc, institution);
  doc.fontSize(14).text('Student Fee Statement');
  if (header.status === 'Cancelled') {
    doc.fillColor('#990000').text('CANCELLED ASSIGNMENT - Historical Reference Only').fillColor('black');
  }
  doc.fontSize(9).fillColor('#555555').text(`Generated on: ${header.today} (Account statement, not a tax invoice)`).fillColor('black');
  doc.moveDown(0.75).fontSize(11);

  writeMixedText(doc, `Student: ${header.first_name} ${header.last_name} (${header.registration_no})`);
  writeMixedText(doc, `Course: ${header.course_name} (${header.duration_months} months)`);
  doc.text(`Academic year: ${header.academic_year} (Plan v${header.version_no}) · Assignment #${header.fee_assignment_id} (${header.status})`);
  doc.text(`Assigned date: ${header.assigned_date} · First due date: ${header.first_due_date}`);
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').text(
    `Assigned: NPR ${totals.assigned}   |   Adjustments: NPR ${totals.adjusted}   |   Valid Payments: NPR ${totals.paid}   |   Outstanding: NPR ${totals.outstanding}`
  );
  doc.font('Helvetica').moveDown(0.75);

  doc.fontSize(12).font('Helvetica-Bold').text('Installment Schedule').font('Helvetica').fontSize(9);
  for (const row of installments) {
    const status = [row.payment_status, row.due_status].filter(Boolean).join(' / ');
    doc.text(
      `#${String(row.installment_number).padStart(2, '0')}  Due: ${row.due_date}  |  Original: NPR ${row.amount_due}  |  Paid: NPR ${row.paid}  |  Adj: NPR ${row.adjusted}  |  Outstanding: NPR ${row.outstanding}  |  ${status}`
    );
  }

  doc.moveDown(0.75).fontSize(12).font('Helvetica-Bold').text('Approved Fee Adjustments (Active)').font('Helvetica').fontSize(9);
  if (!adjustments.length) {
    doc.text('None.');
  } else {
    for (const j of adjustments) {
      writeMixedText(doc, `${j.adjustment_date}  |  ${j.adjustment_type}: NPR ${j.amount}  |  Reason: ${j.reason}`);
    }
  }

  doc.moveDown(0.75).fontSize(12).font('Helvetica-Bold').text('Valid Payment Allocations').font('Helvetica').fontSize(9);
  if (!allocations.length) {
    doc.text('None.');
  } else {
    for (const a of allocations) {
      writeMixedText(doc, `${a.payment_date}  |  Receipt: ${a.receipt_number}  |  ${a.payment_method}  |  Inst #${a.installment_number}  |  NPR ${a.allocated_amount}`);
    }
  }

  doc.end();
  return output;
}

export async function sendFeeStatement(db, institution, req, res, ownerFilter, assignmentIdParam) {
  const idParsed = positiveId.safeParse(assignmentIdParam);
  if (!idParsed.success) return res.status(400).json({ error: 'Invalid fee assignment ID.' });
  if (!institution?.trim()) {
    return res.status(503).json({ error: 'Configure the institution name on the backend before generating fee statements.' });
  }
  const data = await fetchStatementData(db, idParsed.data, ownerFilter);
  if (!data) return res.status(404).json({ error: 'Fee assignment not found.' });
  const pdf = await generateStatementPDF(institution, data);
  res.attachment(`fee-statement-${data.header.registration_no}-${idParsed.data}.pdf`).send(pdf);
}

export async function studentAssignmentsList(db, req, res) {
  const { role, mustChangePassword } = res.locals.account;
  if (!['Admin', 'Accountant'].includes(role) || mustChangePassword) {
    return res.status(403).json({ error: 'A permanent Admin or Accountant login is required.' });
  }
  const idParsed = positiveId.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'Invalid student ID.' });
  const [rows] = await db.execute(
    `SELECT a.fee_assignment_id, a.total_fee, a.status,
            DATE_FORMAT(a.assigned_date, '%Y-%m-%d') AS assigned_date,
            DATE_FORMAT(a.first_due_date, '%Y-%m-%d') AS first_due_date,
            f.academic_year, f.version_no, c.course_name
     FROM fee_assignments a
     JOIN course_fee_structures f ON f.fee_structure_id = a.fee_structure_id
     JOIN courses c ON c.course_id = f.course_id
     WHERE a.student_id = ?
     ORDER BY a.fee_assignment_id DESC`,
    [idParsed.data]
  );
  res.json(rows);
}

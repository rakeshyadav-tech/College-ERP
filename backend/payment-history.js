import express from 'express';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { writeMixedText, collectPdfBuffer } from './pdf-utils.js';

const id = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(n => n <= 2147483647);
const search = z.object({ registrationNo: z.string().trim().min(1).max(255).optional(), before: id.optional() }).strict();
const reversal = z.object({ reason: z.string().trim().min(1).max(1000) }).strict();
const summary = `p.payment_id,p.receipt_number,p.amount,p.payment_method,s.registration_no,s.first_name,s.last_name,
  DATE_FORMAT(p.payment_date,'%Y-%m-%d') AS payment_date,DATE_FORMAT(p.created_at,'%Y-%m-%d %H:%i:%s') AS entered_at,
  u.username AS accountant,r.reversal_id`;
const joins = `FROM payments p JOIN students s USING(student_id) JOIN users u ON u.user_id=p.recorded_by
  LEFT JOIN payment_reversals r USING(payment_id)`;

async function receiptPDF(institution, rows) {
  const p = rows[0];
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Payment receipt ${p.receipt_number}` } });
  const output = collectPdfBuffer(doc);
  const line = value => writeMixedText(doc, value);
  doc.fontSize(20);
  line(institution);
  doc.fontSize(16).text('Payment receipt');
  if (p.reversal_id) doc.fillColor('#990000').text('REVERSED - not valid as proof of payment').fillColor('black');
  doc.moveDown().fontSize(12);
  line(`Receipt: ${p.receipt_number}`);
  line(`Student: ${p.first_name} ${p.last_name} (${p.registration_no})`);
  doc.text(`Payment date: ${p.payment_date}`).text(`Method: ${p.payment_method}`).text(`Amount received: NPR ${p.amount}`);
  line(`Recorded by: ${p.accountant}`);
  doc.moveDown().text('Installments covered:');
  for (const row of rows) doc.text(`Assignment ${row.fee_assignment_id}, installment ${row.installment_number} (${row.due_date}): NPR ${row.allocated_amount}`);
  doc.end();
  return output;
}

export function paymentHistoryRoutes(db, institution) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (res.locals.account.mustChangePassword) return res.status(403).json({ error: 'Change your temporary password first.' });
    next();
  });
  router.get('/history', async (req, res) => {
    const parsed = search.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment history filter.' });
    const { before, registrationNo } = parsed.data;
    const conditions = [], params = [];
    if (res.locals.account.role === 'Student') {
      if (registrationNo) return res.status(403).json({ error: 'Students can view only their own history.' });
      conditions.push('p.student_id=(SELECT student_id FROM users WHERE user_id=?)');
      params.push(req.session.userId);
    } else if (registrationNo) {
      conditions.push('s.registration_no=?');
      params.push(registrationNo);
    }
    if (before) { conditions.push('p.payment_id<?'); params.push(before); }
    const [rows] = await db.execute(`SELECT ${summary} ${joins} ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
      ORDER BY p.payment_id DESC LIMIT 26`, params);
    res.json({ payments: rows.slice(0,25), next: rows.length > 25 ? rows[24].payment_id : null });
  });
  router.get('/:id/receipt', async (req, res) => {
    const parsed = id.safeParse(req.params.id);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment ID.' });
    const personal = res.locals.account.role === 'Student';
    const [rows] = await db.execute(
      `SELECT ${summary},i.fee_assignment_id,i.installment_number,DATE_FORMAT(i.due_date,'%Y-%m-%d') AS due_date,pa.allocated_amount
       ${joins} JOIN payment_allocations pa ON pa.payment_id=p.payment_id JOIN installments i USING(installment_id)
       WHERE p.payment_id=? ${personal ? 'AND p.student_id=(SELECT student_id FROM users WHERE user_id=?)' : ''}
       ORDER BY i.due_date,i.installment_id`, personal ? [parsed.data,req.session.userId] : [parsed.data]
    );
    if (!rows.length) return res.status(404).json({ error: 'Receipt not found.' });
    if (!institution?.trim()) return res.status(503).json({ error: 'Configure the institution name on the backend before issuing receipts.' });
    const pdf = await receiptPDF(institution, rows);
    res.attachment(`payment-${parsed.data}${rows[0].reversal_id ? '-REVERSED' : ''}.pdf`).send(pdf);
  });
  router.post('/:id/reverse', express.json({ limit: '8kb' }), async (req, res) => {
    if (!['Admin','Accountant'].includes(res.locals.account.role)) return res.status(403).json({ error: 'Only staff can reverse payments.' });
    const payment = id.safeParse(req.params.id);
    const data = reversal.safeParse(req.body);
    if (!payment.success || !data.success) return res.status(400).json({ error: 'Select a payment and give a reversal reason (1-1000 characters).' });
    const conn = await db.getConnection();
    try {
      // Payment ownership is immutable. Resolve it before starting the transaction so the
      // first consistent read inside the transaction happens after acquiring the student lock.
      const [[paymentOwner]] = await conn.execute('SELECT student_id FROM payments WHERE payment_id=?', [payment.data]);
      if (!paymentOwner) return res.status(404).json({ error: 'Payment not found.' });
      await conn.beginTransaction();
      await conn.execute('SELECT student_id FROM students WHERE student_id=? FOR UPDATE', [paymentOwner.student_id]);
      const [[existing]] = await conn.execute('SELECT reversal_id FROM payment_reversals WHERE payment_id=?', [payment.data]);
      if (existing) { await conn.rollback(); return res.status(409).json({ error: 'This payment is already reversed.' }); }
      await conn.execute('INSERT INTO payment_reversals(payment_id,reason,reversed_by) VALUES(?,?,?)', [payment.data,data.data.reason,req.session.userId]);
      await conn.execute(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id,description) VALUES(?,'payment_reversed','payments',?,?)`,
        [req.session.userId,payment.data,data.data.reason]);
      await conn.commit();
      res.status(204).end();
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally { conn.release(); }
  });
  return router;
}

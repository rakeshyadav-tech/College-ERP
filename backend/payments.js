import express from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';

const previewInput = z.object({
  registrationNo: z.string().trim().min(1).max(255),
  paymentDate: z.iso.date().refine(value => value >= '1000-01-01')
}).strict();
const rupees = z.string().regex(/^[0-9]{1,10}$/).refine(value => /[1-9]/.test(value));
const paymentInput = previewInput.extend({
  amount: rupees,
  paymentMethod: z.enum(['Cash', 'Bank Transfer']),
  referenceNumber: z.string().trim().max(255).optional(),
  allocations: z.array(z.object({ installmentId: z.number().int().positive(), amount: rupees }).strict()).min(1).optional()
});

export function paymentRoutes(db) {
  const router = express.Router();
  router.post(['/', '/preview'], (req, res, next) => {
    if (res.locals.account.role !== 'Accountant' || res.locals.account.mustChangePassword) {
      return res.status(403).json({ error: 'A permanent Accountant login is required to record a payment.' });
    }
    next();
  }, express.json({ limit: '128kb' }), async (req, res) => {
    const preview = req.path.replace(/\/$/, '') === '/preview';
    const parsed = (preview ? previewInput : paymentInput).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: `Invalid payment field: ${parsed.error.issues[0].path.join('.') || 'request'}. Check the student, date and whole-rupee amounts.` });
    const { registrationNo, amount, paymentDate, paymentMethod, referenceNumber } = parsed.data;
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[student]] = await conn.execute(
        `SELECT student_id, ? > CURRENT_DATE AS future FROM students WHERE registration_no = ? ${preview ? '' : 'FOR UPDATE'}`,
        [paymentDate, registrationNo]
      );
      if (!student || student.future) {
        await conn.rollback();
        return res.status(student ? 400 : 404).json({ error: student ? 'Payment date cannot be in the future.' : 'No student has that registration number.' });
      }
      const eligible = `FROM installments i JOIN fee_assignments a ON a.fee_assignment_id=i.fee_assignment_id
        WHERE a.student_id=? AND a.status='Active' AND a.assigned_date<=? AND i.due_date<=?`;
      const params = [student.student_id, paymentDate, paymentDate];
      if (!preview) await conn.execute(`SELECT i.installment_id ${eligible} ORDER BY i.installment_id FOR UPDATE`, params);
      // Take the first balance snapshot only after acquiring the installment locks.
      const [rows] = await conn.execute(
        `WITH due AS (SELECT i.* ${eligible}),
         paid AS (
           SELECT pa.installment_id,
             SUM(IF(r.reversal_id IS NULL, pa.allocated_amount, 0)) AS now_paid,
             SUM(IF(p.payment_date<=? AND (r.reversal_id IS NULL OR DATE(r.reversal_date)>?), pa.allocated_amount, 0)) AS then_paid
           FROM due JOIN payment_allocations pa USING (installment_id)
           JOIN payments p ON p.payment_id=pa.payment_id
           LEFT JOIN payment_reversals r ON r.payment_id=p.payment_id
           WHERE p.student_id=? GROUP BY pa.installment_id
         ), adjusted AS (
           SELECT aa.installment_id,
             SUM(IF(f.status='Active', aa.allocated_amount, 0)) AS now_adjusted,
             SUM(IF(DATE(f.adjustment_date)<=? AND (f.status='Active' OR DATE(replacement.adjustment_date)>?), aa.allocated_amount, 0)) AS then_adjusted
           FROM due JOIN adjustment_allocations aa USING (installment_id)
           JOIN fee_adjustments f ON f.adjustment_id=aa.adjustment_id AND f.fee_assignment_id=due.fee_assignment_id
           LEFT JOIN fee_adjustments replacement ON replacement.replaces_adjustment_id=f.adjustment_id
           GROUP BY aa.installment_id
         )
         SELECT due.installment_id, DATE_FORMAT(due.due_date,'%Y-%m-%d') AS due_date,
           due.installment_number, due.fee_assignment_id, CAST(due.amount_due - GREATEST(
             COALESCE(now_paid,0)+COALESCE(now_adjusted,0),
             COALESCE(then_paid,0)+COALESCE(then_adjusted,0)) AS SIGNED) AS available
         FROM due LEFT JOIN paid USING (installment_id) LEFT JOIN adjusted USING (installment_id)
         ORDER BY due.due_date, due.installment_id`,
        [...params, paymentDate, paymentDate, student.student_id, paymentDate, paymentDate]
      );

      const payable = rows.filter(row => BigInt(row.available) > 0n);
      if (preview) {
        await conn.commit();
        return res.json({ installments: payable, total: payable.reduce((sum, r) => sum + BigInt(r.available), 0n).toString() });
      }
      const chosen = parsed.data.allocations;
      const selected = chosen && new Map(chosen.map(a => [a.installmentId, BigInt(a.amount)]));
      if (selected && (selected.size !== chosen.length ||
          chosen.reduce((sum, a) => sum + BigInt(a.amount), 0n) !== BigInt(amount))) {
        await conn.rollback();
        return res.status(400).json({ error: 'Choose each installment once. The split must equal the payment amount.' });
      }
      let remaining = BigInt(amount);
      const allocations = [];
      for (const { available, ...installment } of payable) {
        const capacity = BigInt(available);
        const applied = selected ? (selected.get(installment.installment_id) ?? 0n) : (capacity < remaining ? capacity : remaining);
        if (applied > capacity) break;
        if (applied > 0n) {
          allocations.push({ ...installment, amount: applied.toString() });
          remaining -= applied;
        }
        if (!remaining) break;
      }
      if (remaining) {
        await conn.rollback();
        if (selected) return res.status(409).json({ error: 'An installment is not eligible or its available balance is too small. Refresh the preview. No payment was saved.' });
        return res.status(409).json({ error: `Only NPR ${BigInt(amount) - remaining} can be applied on this date. No payment was saved.` });
      }
      const receiptNumber = `ERP-${randomUUID()}`;
      const [payment] = await conn.execute(
        `INSERT INTO payments (student_id, amount, payment_date, payment_method, reference_number, receipt_number, recorded_by)
         VALUES (?,?,?,?,?,?,?)`,
        [student.student_id, amount, paymentDate, paymentMethod, referenceNumber || null, receiptNumber, req.session.userId]
      );
      for (const allocation of allocations) {
        await conn.execute('INSERT INTO payment_allocations (payment_id, installment_id, allocated_amount) VALUES (?,?,?)',
          [payment.insertId, allocation.installment_id, allocation.amount]);
      }
      const [[sum]] = await conn.execute('SELECT SUM(allocated_amount) = CAST(? AS DECIMAL(12,2)) AS matches_total FROM payment_allocations WHERE payment_id=?', [amount, payment.insertId]);
      if (!sum.matches_total) throw new Error('Payment allocation total mismatch.');
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
         VALUES (?, 'payment_recorded', 'payments', ?, 'Accountant recorded and allocated payment')`,
        [req.session.userId, payment.insertId]
      );
      await conn.commit();
      res.status(201).json({ receiptNumber, amount, allocations });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  });
  return router;
}

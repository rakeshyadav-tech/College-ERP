import express from 'express';
import { z } from 'zod';
import { createAssignment, installmentAmounts } from './fee-schedule.js';

const lookup = z.object({ registrationNo: z.string().trim().min(1).max(255) }).strict();
const id = z.number().int().positive().max(2147483647);
const target = lookup.extend({ assignmentId: id });
const reason = z.string().trim().min(1).max(1000);
const replacement = target.extend({
  planId: id, firstDueDate: z.iso.date().refine(v => v >= '1000-01-01' && v <= '9999-01-31'), reason
});
const newAssignment = lookup.extend({
  planId: id, firstDueDate: z.iso.date().refine(v => v >= '1000-01-01' && v <= '9999-01-31')
});
const approval = target.extend({
  adjustmentType: z.enum(['Scholarship', 'Discount']), amount: z.string().regex(/^[1-9]\d{0,9}$/), reason
});
const correction = approval.extend({ adjustmentId: id, correctionReason: reason });

class Conflict extends Error {}

async function replace(conn, student, data, actor) {
  const [[paid]] = await conn.execute(
    `SELECT 1 FROM installments i JOIN payment_allocations pa USING (installment_id)
     WHERE i.fee_assignment_id=? AND NOT EXISTS
       (SELECT 1 FROM payment_reversals r WHERE r.payment_id=pa.payment_id) LIMIT 1`, [data.assignmentId]
  );
  if (paid) throw new Conflict('This assignment has a valid payment. Use a fee adjustment for a reduction.');
  const [[plan]] = await conn.execute(
    `SELECT f.total_fee,f.installment_count FROM course_fee_structures f JOIN courses c USING(course_id)
     WHERE f.fee_structure_id=? AND f.course_id=? AND f.is_active=1 AND c.is_active=1 FOR SHARE`,
    [data.planId, student.course_id]
  );
  if (!plan) throw new Conflict('Choose an active fee plan for this student’s active course.');
  await conn.execute(
    `UPDATE fee_assignments SET status='Cancelled',cancelled_by=?,cancelled_at=CURRENT_TIMESTAMP,cancel_reason=?
     WHERE fee_assignment_id=?`, [actor, data.reason, data.assignmentId]
  );
  const newId = await createAssignment(conn, student.student_id, data.planId, plan, data.firstDueDate);
  await conn.execute(
    `INSERT INTO audit_logs (user_id,action,entity_type,entity_id,description,new_values) VALUES
     (?,'assignment_cancelled','fee_assignments',?,?,JSON_OBJECT('replacementId',?)),
     (?,'fee_assigned','fee_assignments',?,'Replacement fee assigned with twelve installments',JSON_OBJECT('replacesId',?))`,
    [actor,data.assignmentId,data.reason,newId,actor,newId,data.assignmentId]
  );
  return { assignmentId: newId };
}

async function adjust(conn, student, data, actor) {
  let original;
  if (data.adjustmentId) {
    [[original]] = await conn.execute(
      `SELECT amount FROM fee_adjustments WHERE adjustment_id=? AND fee_assignment_id=? AND status='Active' FOR UPDATE`,
      [data.adjustmentId,data.assignmentId]
    );
    if (!original) throw new Conflict('That adjustment is not active on the selected assignment.');
    await conn.execute("UPDATE fee_adjustments SET status='Superseded' WHERE adjustment_id=?", [data.adjustmentId]);
  }
  const [rows] = await conn.execute(
    `SELECT i.installment_id,i.amount_due,${installmentAmounts} FROM installments i
     JOIN fee_assignments a USING(fee_assignment_id) WHERE a.fee_assignment_id=? AND a.student_id=?
     ORDER BY i.due_date,i.installment_id`, [data.assignmentId,student.student_id]
  );
  let remaining = Number(data.amount);
  const split = [];
  for (const row of rows) {
    const available = Number(row.amount_due) - Number(row.paid) - Number(row.adjusted);
    if (available < 0) throw new Error('Installment has a negative balance.');
    const amount = Math.min(available, remaining);
    if (amount) split.push([row.installment_id, amount]);
    remaining -= amount;
    if (!remaining) break;
  }
  if (remaining) throw new Conflict(`The maximum adjustment is NPR ${Number(data.amount) - remaining}. Nothing was changed.`);
  const [result] = await conn.execute(
    `INSERT INTO fee_adjustments (fee_assignment_id,adjustment_type,amount,reason,approved_by,replaces_adjustment_id,correction_reason)
     VALUES (?,?,?,?,?,?,?)`, [data.assignmentId,data.adjustmentType,data.amount,data.reason,actor,data.adjustmentId ?? null,data.correctionReason ?? null]
  );
  for (const [installmentId, amount] of split) {
    await conn.execute('INSERT INTO adjustment_allocations (adjustment_id,installment_id,allocated_amount) VALUES (?,?,?)',
      [result.insertId,installmentId,amount]);
  }
  await conn.execute(
    `INSERT INTO audit_logs (user_id,action,entity_type,entity_id,description,old_values,new_values)
     VALUES (?,?,'fee_adjustments',?,?,?,?)`,
    [actor,original ? 'adjustment_corrected' : 'adjustment_approved',result.insertId,data.correctionReason ?? data.reason,
      original ? JSON.stringify({ adjustmentId: data.adjustmentId, amount: original.amount }) : null,
      JSON.stringify({ amount: data.amount, adjustmentType: data.adjustmentType })]
  );
  return { adjustmentId: result.insertId };
}

export function feeManagementRoutes(db) {
  const router = express.Router();
  router.use(express.json({ limit: '32kb' }));
  router.post('/lookup', async (req, res) => {
    const parsed = lookup.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter a student registration number.' });
    const [[student]] = await db.execute('SELECT student_id,course_id,first_name,last_name,registration_no FROM students WHERE registration_no=?', [parsed.data.registrationNo]);
    if (!student) return res.status(404).json({ error: 'Student not found.' });
    const [assignments] = await db.execute(
      `SELECT a.fee_assignment_id,a.total_fee,f.academic_year,f.version_no,
       SUM(i.amount_due-paid-adjusted) AS outstanding FROM
       (SELECT i.fee_assignment_id,i.amount_due,${installmentAmounts} FROM installments i
        JOIN fee_assignments a USING(fee_assignment_id) WHERE a.student_id=? AND a.status='Active') i
       JOIN fee_assignments a USING(fee_assignment_id) JOIN course_fee_structures f USING(fee_structure_id)
       GROUP BY a.fee_assignment_id,f.fee_structure_id ORDER BY a.fee_assignment_id`, [student.student_id]
    );
    const [adjustments] = await db.execute(
      `SELECT j.adjustment_id,j.fee_assignment_id,j.amount,j.adjustment_type,j.reason,j.status FROM fee_adjustments j
       JOIN fee_assignments a USING(fee_assignment_id) WHERE a.student_id=? AND a.status='Active' ORDER BY j.adjustment_id`, [student.student_id]
    );
    const [plans] = await db.execute(
      `SELECT fee_structure_id,academic_year,version_no,total_fee FROM course_fee_structures f JOIN courses c USING(course_id)
       WHERE c.course_id=? AND c.is_active=1 AND f.is_active=1 ORDER BY academic_year,version_no`, [student.course_id]
    );
    res.json({ name: `${student.first_name} ${student.last_name}`, registrationNo: student.registration_no, assignments, adjustments, plans });
  });
  router.post('/assign', async (req, res) => {
    const parsed = newAssignment.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: `Invalid fee assignment field: ${parsed.error.issues[0].path.join('.') || 'request'}.` });
    const data = parsed.data;
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[student]] = await conn.execute('SELECT student_id, course_id FROM students WHERE registration_no = ? FOR UPDATE', [data.registrationNo]);
      if (!student) throw new Conflict('Student not found.');
      const [[plan]] = await conn.execute(
        `SELECT f.total_fee, f.installment_count FROM course_fee_structures f JOIN courses c USING(course_id)
         WHERE f.fee_structure_id = ? AND f.course_id = ? AND f.is_active = 1 AND c.is_active = 1 AND f.total_fee > 0 FOR SHARE`,
        [data.planId, student.course_id]
      );
      if (!plan) throw new Conflict('Choose an active fee plan for this student’s active course.');
      const assignmentId = await createAssignment(conn, student.student_id, data.planId, plan, data.firstDueDate);
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, new_values)
         VALUES (?, 'fee_assigned', 'fee_assignments', ?, 'Admin assigned a fee plan with twelve installments', ?)`,
        [req.session.userId, assignmentId, JSON.stringify({ studentId: student.student_id, planId: data.planId, firstDueDate: data.firstDueDate, totalFee: plan.total_fee })]
      );
      await conn.commit();
      res.status(201).json({ assignmentId });
    } catch (error) {
      await conn.rollback();
      if (error instanceof Conflict) return res.status(409).json({ error: error.message });
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This student already has an active assignment for that plan.' });
      throw error;
    } finally {
      conn.release();
    }
  });
  for (const [path, schema, operation] of [['/replace', replacement, replace], ['/approve', approval, adjust], ['/correct', correction, adjust]]) {
    router.post(path, async (req, res) => {
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: `Invalid fee management field: ${parsed.error.issues[0].path.join('.') || 'request'}.` });
      const data = parsed.data;
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        // Payments lock the same student first. Read balances only after that lock is held.
        const [[student]] = await conn.execute('SELECT student_id,course_id FROM students WHERE registration_no=? FOR UPDATE', [data.registrationNo]);
        const [[assignment]] = student ? await conn.execute(
          "SELECT fee_assignment_id FROM fee_assignments WHERE fee_assignment_id=? AND student_id=? AND status='Active' FOR UPDATE",
          [data.assignmentId, student.student_id]
        ) : [[]];
        if (!assignment) throw new Conflict('No such active assignment for this student. Look up the student again.');
        const result = await operation(conn, student, data, req.session.userId);
        await conn.commit();
        res.status(201).json(result);
      } catch (error) {
        await conn.rollback();
        if (error instanceof Conflict) return res.status(409).json({ error: error.message });
        if (error.code === 'ER_DUP_ENTRY' && path === '/replace') return res.status(409).json({ error: 'This student already has an active assignment for that plan.' });
        throw error;
      } finally {
        conn.release();
      }
    });
  }
  return router;
}

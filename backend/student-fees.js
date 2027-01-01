import { installmentAmounts, classifyInstallment } from './fee-schedule.js';

export async function fetchStudentSchedule(db, userId) {
  const [rows] = await db.execute(
    `WITH schedule AS (
       SELECT a.fee_assignment_id, c.course_name, f.academic_year, f.version_no,
              i.installment_id, i.installment_number,
              DATE_FORMAT(i.due_date, '%Y-%m-%d') AS due_date,
              DATE_FORMAT(CURRENT_DATE, '%Y-%m-%d') AS today,
              i.amount_due,
              ${installmentAmounts}
       FROM users u JOIN fee_assignments a ON a.student_id = u.student_id
       JOIN installments i ON i.fee_assignment_id = a.fee_assignment_id
       JOIN course_fee_structures f ON f.fee_structure_id = a.fee_structure_id
       JOIN courses c ON c.course_id = f.course_id
       WHERE u.user_id = ? AND a.status = 'Active'
     )
     SELECT schedule.*, amount_due - paid - adjusted AS outstanding,
            SUM(amount_due) OVER () AS total_assigned, SUM(paid) OVER () AS total_paid,
            SUM(adjusted) OVER () AS total_adjusted, SUM(amount_due - paid - adjusted) OVER () AS total_outstanding
     FROM schedule ORDER BY fee_assignment_id, installment_number`,
    [userId]
  );
  const totals = rows.length ? {
    assigned: rows[0].total_assigned, paid: rows[0].total_paid,
    adjusted: rows[0].total_adjusted, outstanding: rows[0].total_outstanding
  } : { assigned: '0.00', paid: '0.00', adjusted: '0.00', outstanding: '0.00' };
  const installments = rows.map(({ total_assigned, total_paid, total_adjusted, total_outstanding, today, ...row }) => ({
    ...row,
    ...classifyInstallment(row, today)
  }));
  return { totals, installments };
}

export function buildDueNotifications(installments) {
  const priority = { Overdue: 0, 'Due Today': 1, Upcoming: 2 };
  return installments
    .filter(row => row.due_status !== null)
    .map(row => ({
      fee_assignment_id: row.fee_assignment_id,
      course_name: row.course_name,
      academic_year: row.academic_year,
      version_no: row.version_no,
      installment_id: row.installment_id,
      installment_number: row.installment_number,
      due_date: row.due_date,
      outstanding: row.outstanding,
      payment_status: row.payment_status,
      due_status: row.due_status,
      message: `Installment #${row.installment_number} (${row.course_name} ${row.academic_year}) of NPR ${row.outstanding} is ${row.due_status.toLowerCase()} (due ${row.due_date}).`
    }))
    .sort((a, b) => (priority[a.due_status] - priority[b.due_status]) || a.due_date.localeCompare(b.due_date) || (a.installment_number - b.installment_number));
}

export async function studentFees(db, req, res) {
  const { role, mustChangePassword } = res.locals.account;
  if (role !== 'Student' || mustChangePassword) {
    return res.status(403).json({ error: 'Sign in with a permanent Student password to view your fees.' });
  }
  const { totals, installments } = await fetchStudentSchedule(db, req.session.userId);
  res.json({ totals, installments });
}

export async function studentNotifications(db, req, res) {
  const { role, mustChangePassword } = res.locals.account;
  if (role !== 'Student' || mustChangePassword) {
    return res.status(403).json({ error: 'Sign in with a permanent Student password to view due notifications.' });
  }
  const { installments } = await fetchStudentSchedule(db, req.session.userId);
  const notifications = buildDueNotifications(installments);
  res.json({ notifications });
}

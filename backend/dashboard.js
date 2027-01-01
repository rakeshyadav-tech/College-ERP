import { installmentAmounts } from './fee-schedule.js';
import { fetchStudentSchedule, buildDueNotifications } from './student-fees.js';

const outstandingTotalSql = `
  SELECT COALESCE(SUM(i.amount_due - i.paid - i.adjusted), 0) AS total_outstanding
  FROM (
    SELECT i.amount_due, ${installmentAmounts}
    FROM installments i
    JOIN fee_assignments a ON a.fee_assignment_id = i.fee_assignment_id
    WHERE a.status = 'Active'
  ) i`;

async function adminSummary(db) {
  const [[students]] = await db.execute(
    `SELECT COUNT(*) AS total_students,
            COALESCE(SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END), 0) AS active_students
     FROM students`
  );
  const [[collected]] = await db.execute(
    `SELECT COALESCE(SUM(p.amount), 0) AS total_collected
     FROM payments p
     WHERE NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = p.payment_id)`
  );
  const [[outstanding]] = await db.execute(outstandingTotalSql);
  const [registrationOverview] = await db.execute(
    `SELECT DATE_FORMAT(created_at, '%Y-%m') AS month,
            COUNT(*) AS count
     FROM audit_logs
     WHERE action = 'student_registered' AND entity_type = 'students'
     GROUP BY DATE_FORMAT(created_at, '%Y-%m')
     ORDER BY month DESC
     LIMIT 6`
  );
  const [recentFinancialActivities] = await db.execute(
    `SELECT al.audit_log_id, al.action, al.entity_type, al.entity_id,
            al.description, u.username AS performed_by,
            DATE_FORMAT(al.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM audit_logs al
     JOIN users u ON u.user_id = al.user_id
     WHERE al.action IN (
       'payment_recorded', 'payment_reversed', 'fee_assigned',
       'assignment_cancelled', 'adjustment_approved', 'adjustment_corrected',
       'fee_structure_created'
     )
     ORDER BY al.audit_log_id DESC
     LIMIT 10`
  );
  return {
    role: 'Admin',
    totalStudents: Number(students.total_students),
    activeStudents: Number(students.active_students),
    totalFeesCollected: String(collected.total_collected),
    totalOutstandingDues: String(outstanding.total_outstanding),
    studentRegistrationOverview: registrationOverview.map(r => ({ month: r.month, count: Number(r.count) })),
    recentFinancialActivities
  };
}

async function accountantSummary(db) {
  const [[today]] = await db.execute(
    `SELECT COALESCE(SUM(CASE WHEN p.payment_date = CURRENT_DATE THEN p.amount ELSE 0 END), 0) AS today_collection,
            COUNT(CASE WHEN DATE(p.created_at) = CURRENT_DATE THEN 1 END) AS payments_today
     FROM payments p
     WHERE (p.payment_date = CURRENT_DATE OR p.created_at >= CURRENT_DATE)
       AND NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = p.payment_id)`
  );
  const [[dues]] = await db.execute(
    `SELECT COALESCE(SUM(i.amount_due - i.paid - i.adjusted), 0) AS pending_dues,
            COALESCE(SUM(CASE WHEN i.due_date < CURRENT_DATE AND (i.amount_due - i.paid - i.adjusted) > 0 THEN 1 ELSE 0 END), 0) AS overdue_count,
            COALESCE(SUM(CASE WHEN i.due_date < CURRENT_DATE AND (i.amount_due - i.paid - i.adjusted) > 0 THEN (i.amount_due - i.paid - i.adjusted) ELSE 0 END), 0) AS overdue_amount
     FROM (
       SELECT i.due_date, i.amount_due, ${installmentAmounts}
       FROM installments i
       JOIN fee_assignments a ON a.fee_assignment_id = i.fee_assignment_id
       WHERE a.status = 'Active'
     ) i`
  );
  const [recentPayments] = await db.execute(
    `SELECT p.payment_id, p.receipt_number, s.registration_no, s.first_name, s.last_name,
            p.amount, p.payment_method,
            DATE_FORMAT(p.payment_date, '%Y-%m-%d') AS payment_date,
            DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS entered_at,
            r.reversal_id IS NOT NULL AS reversed
     FROM payments p
     JOIN students s ON s.student_id = p.student_id
     LEFT JOIN payment_reversals r ON r.payment_id = p.payment_id
     ORDER BY p.payment_id DESC
     LIMIT 10`
  );
  return {
    role: 'Accountant',
    todayCollection: String(today.today_collection),
    paymentsRecordedToday: Number(today.payments_today),
    pendingDues: String(dues.pending_dues),
    overdueInstallments: {
      count: Number(dues.overdue_count),
      amount: String(dues.overdue_amount)
    },
    recentPayments: recentPayments.map(p => ({ ...p, reversed: Boolean(p.reversed) }))
  };
}

async function studentSummary(db, userId) {
  const { totals, installments } = await fetchStudentSchedule(db, userId);
  const [approvedAdjustments] = await db.execute(
    `SELECT j.adjustment_id, j.fee_assignment_id, j.adjustment_type, j.amount, j.reason,
            DATE_FORMAT(j.adjustment_date, '%Y-%m-%d') AS adjustment_date
     FROM users u
     JOIN fee_assignments a ON a.student_id = u.student_id
     JOIN fee_adjustments j ON j.fee_assignment_id = a.fee_assignment_id
     WHERE u.user_id = ? AND a.status = 'Active' AND j.status = 'Active'
     ORDER BY j.adjustment_id DESC`,
    [userId]
  );
  const [recentPayments] = await db.execute(
    `SELECT p.payment_id, p.receipt_number, p.amount, p.payment_method,
            DATE_FORMAT(p.payment_date, '%Y-%m-%d') AS payment_date,
            r.reversal_id IS NOT NULL AS reversed
     FROM users u
     JOIN payments p ON p.student_id = u.student_id
     LEFT JOIN payment_reversals r ON r.payment_id = p.payment_id
     WHERE u.user_id = ?
     ORDER BY p.payment_id DESC
     LIMIT 5`,
    [userId]
  );
  return {
    role: 'Student',
    totals,
    approvedAdjustments,
    notifications: buildDueNotifications(installments),
    recentPayments: recentPayments.map(p => ({ ...p, reversed: Boolean(p.reversed) }))
  };
}

export async function dashboardSummary(db, req, res) {
  const { role, mustChangePassword } = res.locals.account;
  if (mustChangePassword) {
    return res.status(403).json({ mustChangePassword: true, error: 'Change your temporary password before accessing the dashboard.' });
  }
  if (role === 'Admin') return res.json(await adminSummary(db));
  if (role === 'Accountant') return res.json(await accountantSummary(db));
  if (role === 'Student') return res.json(await studentSummary(db, req.session.userId));
  return res.status(403).json({ error: 'Unknown role.' });
}

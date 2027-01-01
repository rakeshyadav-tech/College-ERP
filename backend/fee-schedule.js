export async function createAssignment(conn, studentId, planId, plan, firstDueDate) {
  const [assignment] = await conn.execute(
    `INSERT INTO fee_assignments (student_id,fee_structure_id,total_fee,installment_count,first_due_date,assigned_date)
     VALUES (?,?,?,?,?,CURRENT_DATE)`, [studentId,planId,plan.total_fee,plan.installment_count,firstDueDate]
  );
  // Anchor every month on the first date, so January 31 -> February 28 -> March 31.
  const [schedule] = await conn.execute(
    `INSERT INTO installments (fee_assignment_id, installment_number, due_date, amount_due)
     WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<12)
     SELECT a.fee_assignment_id,n,DATE_ADD(a.first_due_date, INTERVAL (n-1) MONTH),
       CASE WHEN n=12 THEN a.total_fee-11*FLOOR(a.total_fee/12) ELSE FLOOR(a.total_fee/12) END
     FROM seq JOIN fee_assignments a ON a.fee_assignment_id=?`, [assignment.insertId]
  );
  if (schedule.affectedRows !== 12) throw new Error('Incomplete installment schedule.');
  return assignment.insertId;
}

// Each allocation path is aggregated separately so multiple payments and discounts do not multiply.
export const installmentAmounts = `
  COALESCE((SELECT SUM(pa.allocated_amount) FROM payment_allocations pa
            JOIN payments p ON p.payment_id = pa.payment_id
            WHERE pa.installment_id = i.installment_id AND p.student_id = a.student_id
              AND NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = p.payment_id)), 0) AS paid,
  COALESCE((SELECT SUM(aa.allocated_amount) FROM adjustment_allocations aa
            JOIN fee_adjustments fa ON fa.adjustment_id = aa.adjustment_id
            WHERE aa.installment_id = i.installment_id AND fa.fee_assignment_id = a.fee_assignment_id
              AND fa.status = 'Active'), 0) AS adjusted`;

function toPaisa(value) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Invalid monetary value: ${text}`);
  const [, sign, whole, frac = ''] = match;
  const amount = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return sign === '-' ? -amount : amount;
}

export function paymentStatus(amountDue, outstanding) {
  const due = toPaisa(amountDue);
  const rem = toPaisa(outstanding);
  if (rem === 0n) return 'Fully Paid';
  if (due > 0n && rem === due) return 'Unpaid';
  if (rem > 0n && rem < due) return 'Partially Paid';
  return 'Unpaid';
}

export function dueStatus(dueDate, outstanding, today) {
  if (toPaisa(outstanding) <= 0n) return null;
  if (dueDate > today) return 'Upcoming';
  if (dueDate === today) return 'Due Today';
  return 'Overdue';
}

export function classifyInstallment(row, today) {
  const currentToday = today ?? row.today;
  return {
    payment_status: paymentStatus(row.amount_due, row.outstanding),
    due_status: dueStatus(row.due_date, row.outstanding, currentToday)
  };
}

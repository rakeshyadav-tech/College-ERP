import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';
import { paymentStatus, dueStatus, classifyInstallment } from '../fee-schedule.js';
import { buildDueNotifications } from '../student-fees.js';
import { financialFixture, financialTestOptions } from '../test-support/financial-fixture.js';

test('paymentStatus and dueStatus follow Section 10 rules accurately', () => {
  assert.equal(paymentStatus('1000.00', '1000.00'), 'Unpaid');
  assert.equal(paymentStatus('1000.00', '400.00'), 'Partially Paid');
  assert.equal(paymentStatus('1000.00', '0.00'), 'Fully Paid');
  assert.equal(paymentStatus('0.00', '0.00'), 'Fully Paid');

  assert.equal(dueStatus('2026-12-20', '100.00', '2026-12-21'), 'Overdue');
  assert.equal(dueStatus('2026-12-21', '100.00', '2026-12-21'), 'Due Today');
  assert.equal(dueStatus('2026-12-22', '100.00', '2026-12-21'), 'Upcoming');
  assert.equal(dueStatus('2026-12-20', '0.00', '2026-12-21'), null);

  assert.deepEqual(
    classifyInstallment({ amount_due: '500.00', outstanding: '250.00', due_date: '2026-12-20' }, '2026-12-21'),
    { payment_status: 'Partially Paid', due_status: 'Overdue' }
  );
  assert.deepEqual(
    classifyInstallment({ amount_due: '500.00', outstanding: '0.00', due_date: '2026-12-20' }, '2026-12-21'),
    { payment_status: 'Fully Paid', due_status: null }
  );
});

test('buildDueNotifications excludes paid installments and sorts by urgency then due date', () => {
  const notifications = buildDueNotifications([
    { fee_assignment_id: 1, course_name: 'BCA', academic_year: '2026', version_no: 1, installment_id: 1, installment_number: 1, due_date: '2026-12-01', outstanding: '0.00', payment_status: 'Fully Paid', due_status: null },
    { fee_assignment_id: 1, course_name: 'BCA', academic_year: '2026', version_no: 1, installment_id: 4, installment_number: 4, due_date: '2027-01-15', outstanding: '500.00', payment_status: 'Unpaid', due_status: 'Upcoming' },
    { fee_assignment_id: 1, course_name: 'BCA', academic_year: '2026', version_no: 1, installment_id: 3, installment_number: 3, due_date: '2026-12-21', outstanding: '300.00', payment_status: 'Partially Paid', due_status: 'Due Today' },
    { fee_assignment_id: 1, course_name: 'BCA', academic_year: '2026', version_no: 1, installment_id: 2, installment_number: 2, due_date: '2026-11-21', outstanding: '500.00', payment_status: 'Unpaid', due_status: 'Overdue' }
  ]);
  assert.deepEqual(notifications.map(n => n.installment_number), [2, 3, 4]);
  assert.match(notifications[0].message, /overdue/i);
});

test('dashboard summary and notification routes enforce auth and role checks', async t => {
  const password = randomUUID();
  const user = {
    user_id: 1, username: 'u', role: 'Admin',
    password_hash: await bcrypt.hash(password, 4), must_change_password: 0
  };
  const db = {
    execute: async sql => {
      if (sql.includes('FROM users u LEFT JOIN students')) return [[user]];
      if (sql.includes('COUNT(*) AS total_students')) return [[{ total_students: 5, active_students: 4 }]];
      if (sql.includes('AS total_collected')) return [[{ total_collected: '1500.00' }]];
      if (sql.includes('AS total_outstanding') && !sql.includes('OVER ()')) return [[{ total_outstanding: '2500.00' }]];
      if (sql.includes('AS today_collection')) return [[{ today_collection: '500.00', payments_today: 1 }]];
      if (sql.includes('AS pending_dues')) return [[{ pending_dues: '2500.00', overdue_count: 2, overdue_amount: '400.00' }]];
      return [[]];
    }
  };
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  assert.equal((await fetch(`${base}/dashboard/summary`)).status, 401);
  assert.equal((await fetch(`${base}/me/notifications`)).status, 401);

  const login = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'u', password })
  });
  const headers = { cookie: login.headers.get('set-cookie').split(';')[0] };

  // Temp password blocked
  user.must_change_password = 1;
  assert.equal((await fetch(`${base}/dashboard/summary`, { headers })).status, 403);
  assert.equal((await fetch(`${base}/me/notifications`, { headers })).status, 403);
  user.must_change_password = 0;

  // Admin summary
  const adminRes = await (await fetch(`${base}/dashboard/summary`, { headers })).json();
  assert.equal(adminRes.role, 'Admin');
  assert.equal(adminRes.totalStudents, 5);
  assert.equal(adminRes.activeStudents, 4);
  assert.equal((await fetch(`${base}/me/notifications`, { headers })).status, 403);

  // Accountant summary
  user.role = 'Accountant';
  const accRes = await (await fetch(`${base}/dashboard/summary`, { headers })).json();
  assert.equal(accRes.role, 'Accountant');
  assert.equal(accRes.todayCollection, '500.00');
  assert.equal(accRes.overdueInstallments.count, 2);
  assert.equal((await fetch(`${base}/me/notifications`, { headers })).status, 403);

  // Student notifications & summary
  user.role = 'Student';
  assert.equal((await fetch(`${base}/me/notifications`, { headers })).status, 200);
  const stuRes = await (await fetch(`${base}/dashboard/summary`, { headers })).json();
  assert.equal(stuRes.role, 'Student');
  assert.deepEqual(stuRes.notifications, []);
});

test('dashboard separates registration from enrollment and entry from collection', financialTestOptions, async t => {
  const { db, actor, cashier, base, post } = await financialFixture(t, '2020-01-01');
  await db.query("UPDATE students SET enrollment_date='2019-12-01'");
  await db.query("INSERT INTO audit_logs(user_id,action,entity_type,entity_id,description,created_at) VALUES(1,'student_registered','students',1,'Registered','2020-01-01')");
  await db.query("UPDATE fee_assignments SET assigned_date='2020-01-01'");
  const response = await post('/payments', { registrationNo: 'TEST', amount: '75', paymentDate: '2020-02-01', paymentMethod: 'Cash' }, cashier);
  assert.equal(response.status, 201);
  const summary = async cookie => (await fetch(`${base}/dashboard/summary`, { headers: { cookie } })).json();
  assert.deepEqual((await summary(actor)).studentRegistrationOverview, [{ month: '2020-01', count: 1 }]);
  const stats = await summary(cashier);
  assert.equal(stats.paymentsRecordedToday, 1);
  assert.equal(stats.todayCollection, '0.00');
});

test('dashboard KPIs exclude reversed payments, superseded adjustments and cancelled assignments', financialTestOptions, async t => {
  const { db, actor, student, cashier, base, post, assignmentId } = await financialFixture(t, '2020-01-01');
  const get = (url, cookie) => fetch(base + url, { headers: { cookie } });

  // Record two payments of 100 each, reverse one
  const today = (await db.execute("SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m-%d') AS d"))[0][0].d;
  const p1 = await post('/payments', { registrationNo: 'TEST', amount: '100', paymentDate: today, paymentMethod: 'Cash' }, cashier);
  assert.equal(p1.status, 201);
  const p2 = await post('/payments', { registrationNo: 'TEST', amount: '100', paymentDate: today, paymentMethod: 'Cash' }, cashier);
  assert.equal(p2.status, 201);
  const [[{ payment_id: p2Id }]] = await db.execute('SELECT payment_id FROM payments ORDER BY payment_id DESC LIMIT 1');
  assert.equal((await post(`/payments/${p2Id}/reverse`, { reason: 'Duplicate entry' }, cashier)).status, 204);

  // Approve 200 adjustment then correct to 150
  const a1 = await (await post('/fee-management/approve', {
    registrationNo: 'TEST', assignmentId, adjustmentType: 'Scholarship', amount: '200', reason: 'Merit'
  }, actor)).json();
  assert.equal((await post('/fee-management/correct', {
    registrationNo: 'TEST', assignmentId, adjustmentId: a1.adjustmentId,
    adjustmentType: 'Scholarship', amount: '150', reason: 'Merit revised', correctionReason: 'Typo'
  }, actor)).status, 201);

  const admin = await (await get('/dashboard/summary', actor)).json();
  assert.equal(admin.totalStudents, 1);
  assert.equal(admin.totalFeesCollected, '100.00');
  assert.equal(admin.totalOutstandingDues, '950.00'); // 1200 - 100 valid paid - 150 active adj

  const acc = await (await get('/dashboard/summary', cashier)).json();
  assert.equal(acc.todayCollection, '100.00');
  assert.equal(acc.paymentsRecordedToday, 1);
  assert.equal(acc.pendingDues, '950.00');
  assert.equal(acc.overdueInstallments.count, 10); // 100+100+50 paid/adjusted covers first 2 fully and 3rd partially

  const stu = await (await get('/dashboard/summary', student)).json();
  assert.equal(stu.totals.paid, '100.00');
  assert.equal(stu.totals.adjusted, '150.00');
  assert.equal(stu.totals.outstanding, '950.00');
  assert.equal(stu.approvedAdjustments.length, 1);
  assert.equal(stu.notifications.length, 10);
});

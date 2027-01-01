import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createAssignment } from '../fee-schedule.js';
import { seedDemoData } from '../scripts/seed-demo.js';
import { decryptStudentField } from '../student-key.js';
import { financialFixture, financialTestOptions } from '../test-support/financial-fixture.js';

test('installment rounding, anchored month-end due dates and leap years', financialTestOptions, async t => {
  const { db } = await financialFixture(t);

  // NPR 100,000 => 11 x 8333 + 1 x 8337, Jan 31 -> Feb 28 -> Mar 31 -> Apr 30
  await db.query("INSERT INTO course_fee_structures(course_id,academic_year,version_no,total_fee) VALUES(1,'2027/28',1,100000)");
  const a1 = await createAssignment(db, 1, 3, { total_fee: '100000', installment_count: 12 }, '2027-01-31');
  const [rows1] = await db.execute(
    "SELECT installment_number, DATE_FORMAT(due_date,'%Y-%m-%d') AS due_date, amount_due FROM installments WHERE fee_assignment_id=? ORDER BY installment_number",
    [a1]
  );
  assert.equal(rows1.length, 12);
  assert.deepEqual(rows1.slice(0, 11).map(r => Number(r.amount_due)), Array(11).fill(8333));
  assert.equal(Number(rows1[11].amount_due), 8337);
  assert.equal(rows1.reduce((sum, r) => sum + Number(r.amount_due), 0), 100000);
  assert.deepEqual(rows1.slice(0, 4).map(r => r.due_date), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);

  // Leap year Feb 29 anchoring
  await db.query("INSERT INTO course_fee_structures(course_id,academic_year,version_no,total_fee) VALUES(1,'2028/29',1,12)");
  const a2 = await createAssignment(db, 1, 4, { total_fee: '12', installment_count: 12 }, '2028-01-31');
  const [rows2] = await db.execute(
    "SELECT DATE_FORMAT(due_date,'%Y-%m-%d') AS due_date FROM installments WHERE fee_assignment_id=? ORDER BY installment_number LIMIT 4",
    [a2]
  );
  assert.deepEqual(rows2.map(r => r.due_date), ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
});

test('concurrent payments serialize on row locks and prevent over-allocation', financialTestOptions, async t => {
  const { db, cashier, post } = await financialFixture(t, '2020-01-01');
  await db.query("UPDATE fee_assignments SET assigned_date='2020-01-01'");
  const target = { registrationNo: 'TEST', paymentDate: '2020-02-01', paymentMethod: 'Cash', amount: '150' };

  // Only NPR 200 is payable on 2020-02-01; two concurrent NPR 150 payments must yield exactly one 201 and one 409
  const results = await Promise.all([
    post('/payments', target, cashier),
    post('/payments', target, cashier)
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);

  const [[sumRow]] = await db.execute('SELECT COUNT(*) AS cnt, COALESCE(SUM(amount),0) AS total FROM payments');
  assert.equal(Number(sumRow.cnt), 1);
  assert.equal(Number(sumRow.total), 150);
  const [[allocRow]] = await db.execute('SELECT COALESCE(SUM(allocated_amount),0) AS total FROM payment_allocations');
  assert.equal(Number(allocRow.total), 150);
});

test('mid-transaction failures roll back registration, payments and adjustments completely', financialTestOptions, async t => {
  const prevConfig = process.env.XDG_CONFIG_HOME;
  const configRoot = await mkdtemp(path.join(tmpdir(), 'erp-rollback-key-'));
  process.env.XDG_CONFIG_HOME = configRoot;
  t.after(() => {
    if (prevConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevConfig;
  });
  const keyDir = path.join(configRoot, 'college-erp');
  await mkdir(keyDir, { recursive: true, mode: 0o700 });
  const key = randomBytes(32);
  await writeFile(path.join(keyDir, 'student-data.key'), key, { mode: 0o600 });

  const { db, actor, cashier, post, assignmentId } = await financialFixture(t, '2020-01-01');
  await db.query("UPDATE fee_assignments SET assigned_date='2020-01-01'");

  // Simulate audit log failure midway through each transaction
  await db.query("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='simulated failure'");

  // 1. Student registration rollback
  const regRes = await post('/students', {
    registrationNo: 'ROLLBACK-01', firstName: 'Fail', lastName: 'Case',
    gender: 'Male', birthDate: '2005-01-01', phone: '9841000999',
    address: 'Test Street', guardianName: 'Guardian', guardianPhone: '9841000888',
    enrollmentDate: '2020-01-01', firstDueDate: '2020-01-01', courseId: 1, planId: 1
  }, actor);
  assert.equal(regRes.status, 500);
  assert.equal((await db.query('SELECT COUNT(*) n FROM students'))[0][0].n, 1);
  assert.equal((await db.query('SELECT COUNT(*) n FROM users'))[0][0].n, 3);
  assert.equal((await db.query('SELECT COUNT(*) n FROM fee_assignments'))[0][0].n, 1);
  assert.equal((await db.query('SELECT COUNT(*) n FROM installments'))[0][0].n, 12);

  // 2. Payment recording & allocation rollback
  const payRes = await post('/payments', {
    registrationNo: 'TEST', amount: '100', paymentDate: '2020-02-01', paymentMethod: 'Cash'
  }, cashier);
  assert.equal(payRes.status, 500);
  assert.equal((await db.query('SELECT COUNT(*) n FROM payments'))[0][0].n, 0);
  assert.equal((await db.query('SELECT COUNT(*) n FROM payment_allocations'))[0][0].n, 0);

  // 3. Adjustment approval rollback
  const adjRes = await post('/fee-management/approve', {
    registrationNo: 'TEST', assignmentId, adjustmentType: 'Scholarship', amount: '100', reason: 'Fail test'
  }, actor);
  assert.equal(adjRes.status, 500);
  assert.equal((await db.query('SELECT COUNT(*) n FROM fee_adjustments'))[0][0].n, 0);
  assert.equal((await db.query('SELECT COUNT(*) n FROM adjustment_allocations'))[0][0].n, 0);

  // Remove trigger, approve an adjustment, then fail correction midway
  await db.query('DROP TRIGGER fail_audit');
  const okAdj = await (await post('/fee-management/approve', {
    registrationNo: 'TEST', assignmentId, adjustmentType: 'Scholarship', amount: '100', reason: 'Valid award'
  }, actor)).json();
  await db.query("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='simulated failure'");
  const corrRes = await post('/fee-management/correct', {
    registrationNo: 'TEST', assignmentId, adjustmentId: okAdj.adjustmentId,
    adjustmentType: 'Scholarship', amount: '150', reason: 'Revised', correctionReason: 'Typo'
  }, actor);
  assert.equal(corrRes.status, 500);
  const [[origStatus]] = await db.execute('SELECT status FROM fee_adjustments WHERE adjustment_id=?', [okAdj.adjustmentId]);
  assert.equal(origStatus.status, 'Active');
  assert.equal((await db.query('SELECT COUNT(*) n FROM fee_adjustments'))[0][0].n, 1);
  await db.query('DROP TRIGGER fail_audit');
});

test('seedDemoData creates valid encrypted demo records once and refuses duplicates', financialTestOptions, async t => {
  const { db } = await financialFixture(t);
  const key = randomBytes(32);

  const result = await seedDemoData(db, key);
  assert.equal(result.createdCredentials.length, 3);
  assert.ok(result.receiptNumber.startsWith('ERP-DEMO-'));

  // Verify encrypted PII round-trips cleanly
  const [[stu]] = await db.execute("SELECT phone, address FROM students WHERE registration_no='DEMO-CSIT-001'");
  assert.equal(decryptStudentField(stu.phone, key), '9841000001');
  assert.equal(decryptStudentField(stu.address, key), 'Putalisadak, Kathmandu');

  // Verify duplicate seed is refused
  await assert.rejects(() => seedDemoData(db, key), /already exists/i);
});

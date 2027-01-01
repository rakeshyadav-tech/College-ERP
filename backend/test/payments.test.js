import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';
import { financialFixture, financialTestOptions } from '../test-support/financial-fixture.js';
import { execFileSync } from 'node:child_process';

test('payment entry requires a permanent Accountant login and a positive whole amount', async t => {
  const password = randomUUID();
  const user = { user_id: 1, username: 'Demo', password_hash: await bcrypt.hash(password, 4), role: 'Admin', must_change_password: 0 };
  const server = createApp({ execute: async () => [[user]] }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = '';
  const post = (path, body) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });

  const pay = amount => post('payments', { amount, registrationNo: 'S1', paymentDate: '2026-01-31', paymentMethod: 'Cash' });
  assert.equal((await pay('100')).status, 401);
  const login = await post('auth/login', { username: 'Demo', password });
  cookie = login.headers.get('set-cookie').split(';')[0];
  for (const role of ['Admin', 'Student']) {
    user.role = role;
    assert.equal((await pay('100')).status, 403);
  }
  user.role = 'Accountant';
  user.must_change_password = 1;
  assert.equal((await pay('100')).status, 403);
  user.must_change_password = 0;
  for (const amount of ['0', '2.5', '-10']) assert.equal((await pay(amount)).status, 400);
});

test('dated previews, manual splits, personal receipts and once-only full reversals', financialTestOptions, async t => {
    const { db, actor, student, cashier, base, post, login } = await financialFixture(t, '2020-01-01');
    await db.query("UPDATE fee_assignments SET assigned_date='2020-01-01'");
    await db.query(`INSERT INTO students(registration_no,first_name,last_name,date_of_birth,gender,phone,address,guardian_name,guardian_phone,course_id,enrollment_date)
      SELECT 'OTHER',first_name,last_name,date_of_birth,gender,phone,address,guardian_name,guardian_phone,course_id,enrollment_date FROM students WHERE student_id=1`);
    await db.query("INSERT INTO users(username,password_hash,role,student_id,must_change_password) SELECT 'OTHER',password_hash,'Student',2,0 FROM users WHERE user_id=2");
    const other = await login('OTHER');
    const target = { registrationNo: 'TEST', paymentDate: '2020-02-01' };
    const preview = async date => (await (await post('/payments/preview', { ...target, paymentDate: date }, cashier)).json()).total;
    assert.equal(await preview('2019-12-31'), '0');
    assert.equal(await preview(target.paymentDate), '200');
    const pay = (amount, allocations) => post('/payments', { ...target, paymentMethod: 'Cash', amount, allocations }, cashier);
    const split = (installmentId, amount) => ({ installmentId, amount });
    assert.equal((await pay('20',[split(2,'10')])).status, 400);
    assert.equal((await pay('20',[split(2,'10'),split(2,'10')])).status, 400);
    assert.equal((await pay('20',[split(3,'20')])).status, 409);
    const first = await pay('75',[split(2,'75')]);
    assert.equal(first.status, 201);
    const { receiptNumber } = await first.json();
    assert.equal(await preview(target.paymentDate), '125');
    assert.equal((await pay('50',[split(2,'50')])).status, 409);
    const get = (path, cookie) => fetch(base + path, { headers: { cookie } });
    const history = async cookie => (await (await get('/payments/history',cookie)).json()).payments;
    const [entry] = await history(student);
    assert.equal(entry.payment_date, target.paymentDate);
    assert.ok(entry.entered_at);
    assert.deepEqual(await history(other), []);
    const receipt = '/payments/1/receipt', reverse = '/payments/1/reverse';
    assert.equal((await get(receipt,other)).status, 404);
    async function pdfText() {
      const r = await get(receipt,student);
      assert.equal(r.headers.get('content-type'), 'application/pdf');
      return execFileSync('pdftotext', ['-','-'], { input: Buffer.from(await r.arrayBuffer()), encoding: 'utf8' });
    }
    const original = await pdfText();
    for (const text of ['Demo College',receiptNumber,'Demo Student (TEST)','2020-02-01','Cash','75.00','installment 2','cashier']) assert.ok(original.includes(text), text);
    assert.ok(!original.includes('REVERSED'));
    const reason = { reason: 'Wrong receipt' };
    assert.equal((await post(reverse,reason,student)).status, 403);
    assert.equal((await post(reverse,{ reason: ' ' },actor)).status, 400);
    await db.query("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='simulated audit failure'");
    assert.equal((await post(reverse,reason,actor)).status, 500);
    assert.equal((await history(student))[0].reversal_id, null);
    await db.query('DROP TRIGGER fail_audit');
    const results = await Promise.all([post(reverse,reason,cashier), post(reverse,reason,actor)]);
    assert.deepEqual(results.map(r => r.status).sort(), [204,409]);
    assert.match(await pdfText(), /REVERSED/);
    assert.equal(await preview(target.paymentDate), '125'); // The payment was valid on its historical date.
    const totals = (await (await get('/me/fees',student)).json()).totals;
    assert.equal(totals.outstanding, '1200.00');
    assert.equal((await db.query('SELECT COUNT(*) n FROM payment_allocations'))[0][0].n, 1);
    assert.equal((await db.query("SELECT COUNT(*) n FROM audit_logs WHERE action='payment_reversed'"))[0][0].n, 1);
    const next = await pay('40');
    assert.equal(next.status, 201);
    const automatic = await next.json();
    assert.notEqual(automatic.receiptNumber,receiptNumber);
    assert.equal(automatic.allocations[0].installment_number,1);
});

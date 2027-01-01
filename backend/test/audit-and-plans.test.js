import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';
import { financialFixture, financialTestOptions } from '../test-support/financial-fixture.js';

test('audit logs, fee plan deactivation and standalone fee assignment enforce Admin auth and validation', async t => {
  const password = randomUUID();
  const user = {
    user_id: 1, username: 'admin', role: 'Admin',
    password_hash: await bcrypt.hash(password, 4), must_change_password: 0
  };
  const db = {
    execute: async sql => {
      if (sql.includes('FROM users u LEFT JOIN students')) return [[user]];
      return [[]];
    }
  };
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const req = (method, url, cookie = '', body) => fetch(base + url, {
    method,
    headers: { cookie, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  // Unauthenticated
  assert.equal((await req('GET', '/audit-logs')).status, 401);
  assert.equal((await req('PATCH', '/fee-plans/1', '', { isActive: false })).status, 401);
  assert.equal((await req('POST', '/fee-management/assign', '', {})).status, 401);

  const login = await req('POST', '/auth/login', '', { username: 'admin', password });
  const cookie = login.headers.get('set-cookie').split(';')[0];

  for (const role of ['Student', 'Accountant']) {
    user.role = role;
    assert.equal((await req('GET', '/audit-logs', cookie)).status, 403);
    assert.equal((await req('PATCH', '/fee-plans/1', cookie, { isActive: false })).status, 403);
    assert.equal((await req('POST', '/fee-management/assign', cookie, {})).status, 403);
  }

  user.role = 'Admin';
  user.must_change_password = 1;
  assert.equal((await req('GET', '/audit-logs', cookie)).status, 403);
  assert.equal((await req('PATCH', '/fee-plans/1', cookie, { isActive: false })).status, 403);
  user.must_change_password = 0;

  assert.equal((await req('GET', '/audit-logs?fromDate=bad', cookie)).status, 400);
  assert.equal((await req('GET', '/audit-logs?extra=1', cookie)).status, 400);
  assert.equal((await req('DELETE', '/audit-logs/1', cookie)).status, 404);
  assert.equal((await req('PATCH', '/fee-plans/1', cookie, { isActive: true })).status, 400);
  assert.equal((await req('PATCH', '/fee-plans/1', cookie, { totalFee: '500' })).status, 400);
  assert.equal((await req('PATCH', '/fee-plans/abc', cookie, { isActive: false })).status, 400);
  assert.equal((await req('POST', '/fee-management/assign', cookie, { registrationNo: 'TEST' })).status, 400);

  const logs = await (await req('GET', '/audit-logs', cookie)).json();
  assert.deepEqual(logs, { logs: [], next: null });
});

test('fee plan deactivation, standalone assignment and audit log filtering persist correctly', financialTestOptions, async t => {
  const { db, actor, base, post } = await financialFixture(t);
  const req = (method, url, cookie, body) => fetch(base + url, {
    method,
    headers: { cookie, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  // Assign plan 2 to existing student TEST
  const assign = await req('POST', '/fee-management/assign', actor, {
    registrationNo: 'TEST', planId: 2, firstDueDate: '2027-02-01'
  });
  assert.equal(assign.status, 201);
  const { assignmentId } = await assign.json();
  const [[countRow]] = await db.execute('SELECT COUNT(*) AS n FROM installments WHERE fee_assignment_id=?', [assignmentId]);
  assert.equal(Number(countRow.n), 12);

  // Duplicate active assignment rejected
  assert.equal((await req('POST', '/fee-management/assign', actor, {
    registrationNo: 'TEST', planId: 2, firstDueDate: '2027-02-01'
  })).status, 409);

  // Deactivate plan 2 -> existing assignment stays Active, new assignment rejected
  assert.equal((await req('PATCH', '/fee-plans/2', actor, { isActive: false })).status, 204);
  const [[assignStatus]] = await db.execute('SELECT status FROM fee_assignments WHERE fee_assignment_id=?', [assignmentId]);
  assert.equal(assignStatus.status, 'Active');

  const logs = await (await req('GET', '/audit-logs?action=fee_structure_deactivated', actor)).json();
  assert.equal(logs.logs.length, 1);
  assert.equal(logs.logs[0].entity_id, 2);
});

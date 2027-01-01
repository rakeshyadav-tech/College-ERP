import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { createApp } from '../app.js';

test('course management requires a permanent Admin login and validates duration', async t => {
  const password = randomUUID();
  const account = { user_id: 1, username: 'Demo', password_hash: await bcrypt.hash(password, 4), role: 'Student', must_change_password: 0 };
  const db = { execute: async sql => sql.includes('FROM users') ? [[account]] : [[]] };
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  assert.equal((await fetch(`${base}/courses`)).status, 401);
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Demo', password })
  });
  const headers = { cookie: login.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  const post = () => fetch(`${base}/courses`, { method: 'POST', headers, body: JSON.stringify({ courseName: 'BCA', durationMonths: 1.5 }) });
  const plan = totalFee => fetch(`${base}/fee-plans`, { method: 'POST', headers, body: JSON.stringify({ courseId: 1, academicYear: '2026/27', totalFee }) });
  const register = () => fetch(`${base}/students`, { method: 'POST', headers, body: '{}' });
  const patch = body => fetch(`${base}/courses/1`, { method: 'PATCH', headers, body: JSON.stringify(body) });
  for (const role of ['Student', 'Accountant']) {
    account.role = role;
    assert.equal((await fetch(`${base}/courses`, { headers })).status, 403);
    assert.equal((await post()).status, 403);
    assert.equal((await patch({ isActive: false })).status, 403);
    assert.equal((await plan('10000')).status, 403);
    assert.equal((await register()).status, 403);
  }
  account.role = 'Admin';
  account.must_change_password = 1;
  assert.equal((await post()).status, 403);
  account.must_change_password = 0;
  assert.equal((await plan('0')).status, 400);
  assert.equal((await register()).status, 400);
  assert.equal((await plan('10000.001')).status, 400);
  assert.equal((await plan('-1')).status, 400);
  assert.equal((await post()).status, 400);
  assert.equal((await patch({ isActive: true })).status, 400);
  assert.deepEqual(await (await fetch(`${base}/courses`, { headers })).json(), []);
});

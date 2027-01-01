import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';

test('only a signed-in Student with a permanent password can read their own schedule', async t => {
  const password = randomUUID();
  const user = { user_id: 7, username: 'Student7', role: 'Student', must_change_password: 0, password_hash: await bcrypt.hash(password, 4) };
  let scheduleReads = 0;
  const db = { execute: async (sql, params) => {
    if (!sql.includes('WITH schedule')) return [[user]];
    assert.deepEqual(params, [user.user_id]);
    scheduleReads++;
    return [[]];
  } };
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const fees = cookie => fetch(`${base}/me/fees?studentId=99`, { headers: { cookie } });
  assert.equal((await fees('')).status, 401);
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user.username, password })
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.deepEqual((await (await fees(cookie)).json()).installments, []);
  user.must_change_password = 1;
  assert.equal((await fees(cookie)).status, 403);
  user.must_change_password = 0;
  user.role = 'Accountant';
  assert.equal((await fees(cookie)).status, 403);
  assert.equal(scheduleReads, 1);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';

test('a temporary login must replace the password and sign in again', async t => {
  const temporary = randomUUID();
  const replacement = randomUUID();
  const account = { user_id: 7, username: 'Demo', role: 'Student', must_change_password: 1, password_hash: await bcrypt.hash(temporary, 4) };
  let auditParams;
  const connection = {
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql, params) {
      if (sql.startsWith('SELECT')) return [[account]];
      if (sql.startsWith('UPDATE users')) {
        account.password_hash = params[0];
        account.must_change_password = 0;
      } else if (sql.startsWith('INSERT INTO audit_logs')) auditParams = params;
      else assert.fail('Unexpected query');
    }
  };
  const server = createApp({ execute: async () => [[account]], getConnection: async () => connection }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const request = (path, cookie, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
    method: body ? 'POST' : 'GET', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const login = password => request('auth/login', '', { username: account.username, password });
  const cookie = async password => (await login(password)).headers.get('set-cookie').split(';')[0];
  const change = (session, currentPassword, newPassword) => request('auth/change-password', session, { currentPassword, newPassword });
  const first = await cookie(temporary);
  const second = await cookie(temporary);
  assert.equal((await request('dashboard', first)).status, 403);
  assert.equal((await change('', temporary, replacement)).status, 401);
  assert.equal((await change(first, temporary, temporary)).status, 400);
  assert.equal((await change(first, 'wrong', replacement)).status, 403);
  assert.equal((await change(first, temporary, replacement)).status, 204);
  assert.deepEqual(auditParams, [7, 7]);
  assert.equal((await request('dashboard', first)).status, 401);
  assert.equal((await request('dashboard', second)).status, 401);
  assert.equal((await login(temporary)).status, 401);
  assert.equal((await request('dashboard', await cookie(replacement))).status, 200);
});

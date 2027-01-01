import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';

test('only an Admin with a permanent password can request an Accountant, not a caller-selected role', async t => {
  const password = randomUUID();
  const user = { user_id: 1, username: 'Admin', role: 'Admin', password_hash: await bcrypt.hash(password, 4), must_change_password: 0 };
  const server = createApp({ execute: async () => [[user]] }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = '';
  const post = (path, body) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const payload = { username: 'cashier' };
  assert.equal((await post('accountants', payload)).status, 401);
  const login = await post('auth/login', { username: user.username, password });
  cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('accountants', { ...payload, role: 'Admin' })).status, 400);
  assert.equal((await post('accountants', { username: '  ' })).status, 400);
  user.must_change_password = 1;
  assert.equal((await post('accountants', payload)).status, 403);
  user.must_change_password = 0;
  for (const role of ['Student', 'Accountant']) {
    user.role = role;
    assert.equal((await post('accountants', payload)).status, 403);
  }
});

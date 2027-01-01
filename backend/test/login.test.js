import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';

test('login checks a bcrypt password and only returns public account fields', async t => {
  const secret = randomUUID();
  const account = {
    user_id: 1, username: 'Demo', password_hash: await bcrypt.hash(secret, 4), role: 'Student', must_change_password: 1
  };
  const db = { execute: async (_sql, [username]) => [username === account.username ? [account] : []] };
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const send = (username, password) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password })
  });

  const success = await send('Demo', secret);
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { username: 'Demo', role: 'Student', mustChangePassword: true });
  const wrong = await send('Demo', 'incorrect');
  const unknown = await send('Missing', secret);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(await wrong.json(), await unknown.json());
  assert.equal((await send('Demo', 'x'.repeat(73))).status, 400);
});

test('protected dashboard rechecks the account; expired and signed-out sessions cannot be reused', async t => {
    const secret = randomUUID();
    const account = { user_id: 2, username: 'Test', password_hash: await bcrypt.hash(secret, 4), role: 'Admin', must_change_password: 0 };
    let active = true;
    const db = { execute: async (_sql, [key]) => [active && [2, 'Test'].includes(key) ? [account] : []] };
    const server = createApp(db, { sessionLifetimeMs: 1000 }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const login = async () => {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Test', password: secret })
      });
      assert.equal(r.status, 200);
      const cookie = r.headers.get('set-cookie');
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Strict/);
      return cookie.split(';')[0];
    };
    const dashboard = cookie => fetch(`${base}/dashboard`, { headers: { cookie } });
    assert.equal((await dashboard('')).status, 401);
    const cookie = await login();
    assert.equal((await (await dashboard(cookie)).json()).role, 'Admin');
    account.must_change_password = 1;
    assert.equal((await dashboard(cookie)).status, 403);
    account.must_change_password = 0;
    assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { cookie } })).status, 204);
    assert.equal((await dashboard(cookie)).status, 401);
    const revoked = await login();
    active = false;
    assert.equal((await dashboard(revoked)).status, 401);
    active = true;
    assert.equal((await dashboard(revoked)).status, 401);
    const expired = await login();
    await new Promise(resolve => setTimeout(resolve, 1050));
    assert.equal((await dashboard(expired)).status, 401);
});

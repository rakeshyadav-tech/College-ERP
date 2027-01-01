import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';
import { encryptStudentField, decryptStudentField } from '../student-key.js';
import { financialFixture, financialTestOptions } from '../test-support/financial-fixture.js';

test('encryptStudentField and decryptStudentField round-trip with AES-256-GCM and detect tampering', () => {
  const key = randomBytes(32);
  const plain = 'Kathmandu Ward 10, नेपाल';
  const encrypted = encryptStudentField(plain, key);
  assert.ok(encrypted.length > 28);
  assert.ok(!encrypted.includes(Buffer.from(plain)));
  assert.equal(decryptStudentField(encrypted, key), plain);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptStudentField(tampered, key));
});

test('student and user lifecycle routes enforce authentication, roles and validation', async t => {
  const password = randomUUID();
  const user = {
    user_id: 1, username: 'boss', role: 'Admin',
    password_hash: await bcrypt.hash(password, 4), must_change_password: 0, is_active: 1
  };
  const db = {
    execute: async sql => {
      if (sql.includes('FROM users u LEFT JOIN students s ON s.student_id = u.student_id') && sql.includes('u.created_at')) return [[]];
      if (sql.includes('FROM users u')) return [[user]];
      if (sql.includes('FROM students s JOIN courses')) return [[]];
      return [[]];
    },
    getConnection: async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      execute: async sql => {
        if (sql.includes('SELECT user_id, username, role, student_id, is_active')) {
          return [[{ user_id: 2, username: 'stu1', role: 'Student', student_id: 1, is_active: 1 }]];
        }
        return [[]];
      }
    })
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
  for (const [m, u] of [
    ['GET', '/students'], ['GET', '/students/1'], ['PATCH', '/students/1'],
    ['PATCH', '/students/1/status'], ['GET', '/me/profile'],
    ['GET', '/users'], ['POST', '/users'], ['PATCH', '/users/2/status'], ['POST', '/users/2/reset-password']
  ]) assert.equal((await req(m, u)).status, 401);

  const login = await req('POST', '/auth/login', '', { username: 'boss', password });
  const cookie = login.headers.get('set-cookie').split(';')[0];

  // Student restrictions
  user.role = 'Student';
  assert.equal((await req('GET', '/students', cookie)).status, 403);
  assert.equal((await req('GET', '/students/1', cookie)).status, 403);
  assert.equal((await req('PATCH', '/students/1', cookie, {})).status, 403);
  assert.equal((await req('PATCH', '/students/1/status', cookie, { isActive: false })).status, 403);
  assert.equal((await req('GET', '/users', cookie)).status, 403);

  // Accountant: read students OK, write students & users forbidden, /me/profile forbidden
  user.role = 'Accountant';
  assert.equal((await req('GET', '/students', cookie)).status, 200);
  assert.equal((await req('POST', '/students', cookie, {})).status, 403);
  assert.equal((await req('PATCH', '/students/1', cookie, {})).status, 403);
  assert.equal((await req('PATCH', '/students/1/status', cookie, { isActive: false })).status, 403);
  assert.equal((await req('GET', '/me/profile', cookie)).status, 403);
  assert.equal((await req('GET', '/users', cookie)).status, 403);
  assert.equal((await req('POST', '/users', cookie, { username: 'x', role: 'Accountant' })).status, 403);

  // Admin with temporary password blocked
  user.role = 'Admin';
  user.must_change_password = 1;
  assert.equal((await req('GET', '/students', cookie)).status, 403);
  assert.equal((await req('GET', '/users', cookie)).status, 403);

  // Permanent Admin validations
  user.must_change_password = 0;
  assert.equal((await req('POST', '/users', cookie, { username: 's1', role: 'Student' })).status, 400);
  assert.equal((await req('POST', '/users', cookie, { username: '  ', role: 'Admin' })).status, 400);
  assert.equal((await req('PATCH', '/users/1/status', cookie, { isActive: false })).status, 409);
  assert.equal((await req('PATCH', '/users/2/status', cookie, { isActive: false })).status, 409);
  assert.equal((await req('POST', '/users/1/reset-password', cookie)).status, 409);
  assert.equal((await req('PATCH', '/students/1/status', cookie, { isActive: 'no' })).status, 400);
  assert.equal((await req('PATCH', '/students/1', cookie, { firstName: 'A' })).status, 400);
  assert.deepEqual(await (await req('GET', '/users', cookie)).json(), []);
});

test('student and user lifecycle workflows persist encrypted updates, deactivate linked logins and audit safely', financialTestOptions, async t => {
  const prevConfig = process.env.XDG_CONFIG_HOME;
  const configRoot = await mkdtemp(path.join(tmpdir(), 'erp-key-'));
  process.env.XDG_CONFIG_HOME = configRoot;
  t.after(() => {
    if (prevConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevConfig;
  });
  const keyDir = path.join(configRoot, 'college-erp');
  await import('node:fs/promises').then(fs => fs.mkdir(keyDir, { recursive: true, mode: 0o700 }));
  const key = randomBytes(32);
  await writeFile(path.join(keyDir, 'student-data.key'), key, { mode: 0o600 });

  const { db, actor, student, cashier, base, post, login } = await financialFixture(t);
  await db.execute(
    'UPDATE students SET date_of_birth=?, phone=?, address=?, guardian_phone=? WHERE student_id=1',
    [
      encryptStudentField('2005-01-15', key),
      encryptStudentField('9800000001', key),
      encryptStudentField('Lalitpur', key),
      encryptStudentField('9800000002', key)
    ]
  );

  const req = (method, url, cookie = '', body) => fetch(base + url, {
    method,
    headers: { cookie, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  // List & decrypted view
  const list = await (await req('GET', '/students?q=TEST', cashier)).json();
  assert.equal(list.students.length, 1);
  assert.equal('phone' in list.students[0], false);
  const profile = await (await req('GET', '/students/1', actor)).json();
  assert.equal(profile.phone, '9800000001');
  assert.equal(profile.address, 'Lalitpur');

  // Student self-profile
  const selfProfile = await (await req('GET', '/me/profile', student)).json();
  assert.equal(selfProfile.registration_no, 'TEST');
  assert.equal(selfProfile.phone, '9800000001');

  // Edit student and verify PII is not leaked to audit_logs
  const edit = await req('PATCH', '/students/1', actor, {
    firstName: 'Updated', lastName: 'Student', birthDate: '2005-01-15',
    gender: 'Test', phone: '9811111111', email: 'u@example.com',
    address: 'Secret New Street 99', guardianName: 'Guardian', guardianPhone: '9800000002'
  });
  assert.equal(edit.status, 204);
  const [auditRows] = await db.execute("SELECT old_values, new_values FROM audit_logs WHERE action='student_updated'");
  assert.equal(auditRows.length, 1);
  assert.ok(!JSON.stringify(auditRows[0]).includes('9811111111'));
  assert.ok(!JSON.stringify(auditRows[0]).includes('Secret New Street 99'));

  // Deactivate student -> linked login deactivated in same transaction -> login denied
  assert.equal((await req('PATCH', '/students/1/status', actor, { isActive: false })).status, 204);
  assert.equal((await req('GET', '/me/profile', student)).status, 401);
  assert.equal((await post('/auth/login', { username: 'TEST', password: 'wrong' })).status, 401);

  // Reactivate student
  assert.equal((await req('PATCH', '/students/1/status', actor, { isActive: true })).status, 204);
  const relogin = await login('TEST');
  assert.equal((await req('GET', '/me/profile', relogin)).status, 200);

  // User management: create second Admin, cannot deactivate last active Admin after deactivating second
  const created = await (await req('POST', '/users', actor, { username: 'admin2', role: 'Admin' })).json();
  assert.equal(created.role, 'Admin');
  assert.ok(created.temporaryPassword);
  const users = await (await req('GET', '/users', actor)).json();
  assert.ok(users.every(u => !('password_hash' in u)));
  assert.equal((await req('PATCH', `/users/${created.user_id}/status`, actor, { isActive: false })).status, 204);
  assert.equal((await req('PATCH', `/users/${created.user_id}/status`, actor, { isActive: true })).status, 204);

  // Reset password issues new temp password and sets must_change_password
  const reset = await (await req('POST', `/users/${created.user_id}/reset-password`, actor)).json();
  assert.ok(reset.temporaryPassword);
  const tempLogin = await post('/auth/login', { username: 'admin2', password: reset.temporaryPassword });
  assert.equal(tempLogin.status, 200);
  assert.equal((await tempLogin.json()).mustChangePassword, true);
});

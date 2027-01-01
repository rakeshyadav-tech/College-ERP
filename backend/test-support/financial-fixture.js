import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import mysql from 'mysql2/promise';
import { createApp } from '../app.js';
import { createAssignment } from '../fee-schedule.js';

export const financialTestOptions = { skip: !process.env.ERP_TEST_MYSQL_SOCKET && 'set ERP_TEST_MYSQL_SOCKET to an isolated MySQL 8 socket' };
export async function financialFixture(t, firstDueDate = '2099-01-31') {
  if (!process.env.ERP_TEST_MYSQL_SOCKET) throw new Error('Private test socket required.');
  const options = { socketPath: process.env.ERP_TEST_MYSQL_SOCKET, user: 'root' };
  const name = `erp_test_${randomUUID().replaceAll('-', '')}`;
  const admin = await mysql.createConnection(options);
  await admin.query(`CREATE DATABASE ${name}`);
  const db = mysql.createPool({ ...options, database: name });
  t.after(async () => { await db.end(); await admin.query(`DROP DATABASE ${name}`); await admin.end(); });
  const schema = await readFile(new URL('../../database/schema.sql', import.meta.url), 'utf8');
  for (const statement of schema.slice(schema.indexOf('CREATE TABLE')).split(';').filter(s => s.trim())) await db.query(statement);
  await db.query("INSERT INTO courses(course_name,duration_months) VALUES('Demo',12)");
  await db.query("INSERT INTO course_fee_structures(course_id,academic_year,version_no,total_fee) VALUES(1,'2026',1,1200),(1,'2027',1,2401)");
  await db.query(`INSERT INTO students(registration_no,first_name,last_name,date_of_birth,gender,phone,address,guardian_name,guardian_phone,course_id,enrollment_date)
    VALUES('TEST','Demo','Student',X'01','Test',X'01',X'01','Guardian',X'01',1,CURRENT_DATE)`);
  const password = randomUUID();
  const hash = await bcrypt.hash(password, 4);
  await db.execute(`INSERT INTO users(username,password_hash,role,student_id,must_change_password)
    VALUES('admin',?,'Admin',NULL,0),('TEST',?,'Student',1,0),('cashier',?,'Accountant',NULL,0)`, [hash,hash,hash]);
  const assignmentId = await createAssignment(db, 1, 1, { total_fee: '1200', installment_count: 12 }, firstDueDate);
  const server = createApp(db, { institutionName: 'Demo College' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = (path, data, cookie = '') => fetch(base + path, { method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  async function login(username) {
    const r = await post('/auth/login', { username, password });
    assert.equal(r.status, 200);
    return r.headers.get('set-cookie').split(';')[0];
  }
  const [actor,student,cashier] = await Promise.all(['admin','TEST','cashier'].map(login));
  return { db, actor, student, cashier, base, post, assignmentId, login, password };
}

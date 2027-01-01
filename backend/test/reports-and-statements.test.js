import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../app.js';
import { renderReportPdf, renderReportExcel } from '../reports.js';
import { financialFixture, financialTestOptions } from '../test-support/financial-fixture.js';
import { execFileSync } from 'node:child_process';
import ExcelJS from 'exceljs';

test('report and fee statement routes enforce auth, roles and validation', async t => {
  const password = randomUUID();
  const user = {
    user_id: 1, username: 'staff', role: 'Admin',
    password_hash: await bcrypt.hash(password, 4), must_change_password: 0
  };
  const db = {
    execute: async sql => {
      if (sql.includes('FROM users u LEFT JOIN students')) return [[user]];
      return [[]];
    }
  };
  const server = createApp(db, { institutionName: 'Demo College' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  for (const url of ['/reports/students', '/me/statement/1', '/students/1/statement/1', '/students/1/assignments']) {
    assert.equal((await fetch(base + url)).status, 401);
  }

  const login = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'staff', password })
  });
  const headers = { cookie: login.headers.get('set-cookie').split(';')[0] };

  // Student restrictions
  user.role = 'Student';
  for (const type of ['students', 'fee-collection', 'outstanding-dues', 'payment-transactions']) {
    assert.equal((await fetch(`${base}/reports/${type}`, { headers })).status, 403);
  }
  assert.equal((await fetch(`${base}/students/1/assignments`, { headers })).status, 403);
  assert.equal((await fetch(`${base}/students/1/statement/1`, { headers })).status, 403);

  // Accountant cannot hit /me/statement/:id
  user.role = 'Accountant';
  for (const type of ['students','payment-transactions']) {
    for (const format of ['json','pdf','xlsx']) {
      assert.equal((await fetch(`${base}/reports/${type}?format=${format}`, { headers })).status, 403);
    }
  }
  assert.equal((await fetch(`${base}/me/statement/1`, { headers })).status, 403);

  // Temp password blocked
  user.role = 'Admin';
  user.must_change_password = 1;
  assert.equal((await fetch(`${base}/reports/students`, { headers })).status, 403);
  user.must_change_password = 0;

  // Validation
  assert.equal((await fetch(`${base}/reports/unknown`, { headers })).status, 404);
  assert.equal((await fetch(`${base}/reports/students?format=csv`, { headers })).status, 400);
  assert.equal((await fetch(`${base}/reports/fee-collection?fromDate=invalid`, { headers })).status, 400);

  for (const path of ['students?fromDate=2020-01-01','fee-collection?status=active',
    'outstanding-dues?fromDate=2020-02-01&toDate=2020-01-01','payment-transactions?courseId=1']) {
    assert.equal((await fetch(`${base}/reports/${path}`, { headers })).status, 400);
  }

  // Empty JSON report succeeds for Admin
  const ok = await fetch(`${base}/reports/students`, { headers });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.type, 'students');
  assert.deepEqual(body.rows, []);

  // Empty PDF report succeeds
  const pdf = await fetch(`${base}/reports/fee-collection?format=pdf`, { headers });
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
});

test('renderReportPdf and renderReportExcel produce valid binary documents', async t => {
  const sample = {
    title: 'Fee Collection Report',
    columns: [
      { key: 'receipt_number', label: 'Receipt No' },
      { key: 'payment_amount', label: 'Amount (NPR)' },
      { key: 'reversal_status', label: 'Status' }
    ],
    rows: [{ receipt_number: 'ERP-1', payment_amount: '500.00', reversal_status: 'Valid' }],
    summary: { validCollectionTotal: '500.00' }
  };
  const pdf = await renderReportPdf('Demo College', sample);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');

  try {
    const xlsx = await renderReportExcel(sample);
    assert.equal(xlsx.subarray(0, 2).toString(), 'PK');
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND') {
      t.skip('exceljs not installed yet');
      return;
    }
    throw error;
  }
});

test('transaction preview and both exports preserve long splits and count money once', financialTestOptions, async t => {
  const { db, base, actor, cashier, post } = await financialFixture(t, '2020-01-01');
  for (let version = 3; version <= 7; version++) {
    const [plan] = await db.execute("INSERT INTO course_fee_structures(course_id,academic_year,version_no,total_fee) VALUES(1,'2026',?,1200)", [version]);
    const result = await post('/fee-management/assign', { registrationNo: 'TEST', planId: plan.insertId, firstDueDate: '2020-01-01' }, actor);
    assert.equal(result.status, 201);
  }
  const [[{ today }]] = await db.query("SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today");
  const payment = await post('/payments', { registrationNo: 'TEST', paymentDate: today, amount: '7200', paymentMethod: 'Cash' }, cashier);
  assert.equal(payment.status, 201);
  const report = async format => {
    const r = await fetch(`${base}/reports/payment-transactions?format=${format}`, { headers: { cookie: actor } });
    assert.equal(r.status, 200);
    return Buffer.from(await r.arrayBuffer());
  };
  const data = JSON.parse(await report('json'));
  assert.equal(data.summary.validTotal, '7200.00');
  const parts = data.rows[0].allocations.split('; ');
  assert.equal(new Set(parts).size, 72);
  const pdf = execFileSync('pdftotext', ['-', '-'], { input: await report('pdf'), encoding: 'utf8' });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await report('xlsx'));
  const sheet = book.worksheets[0];
  const column = sheet.getRow(1).values.indexOf('Allocations');
  const exported = sheet.getColumn(column).values.slice(2).filter(Boolean).join('\n');
  assert.deepEqual(exported.split('\n'), parts);
  for (const part of parts) assert.ok(pdf.replace(/\s+/g, ' ').includes(part), part);
});

test('reports exclude reversed payments and statements enforce student ownership', financialTestOptions, async t => {
  const { db, actor, student, cashier, base, post, assignmentId } = await financialFixture(t, '2020-01-01');
  const get = (url, cookie) => fetch(base + url, { headers: { cookie } });

  const today = (await db.execute("SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m-%d') AS d"))[0][0].d;
  assert.equal((await post('/payments', { registrationNo: 'TEST', amount: '200', paymentDate: today, paymentMethod: 'Cash' }, cashier)).status, 201);
  assert.equal((await post('/payments', { registrationNo: 'TEST', amount: '100', paymentDate: today, paymentMethod: 'Bank Transfer', referenceNumber: 'REF-1' }, cashier)).status, 201);
  const [[{ payment_id: p2Id }]] = await db.execute('SELECT payment_id FROM payments ORDER BY payment_id DESC LIMIT 1');
  assert.equal((await post(`/payments/${p2Id}/reverse`, { reason: 'Wrong entry' }, cashier)).status, 204);

  const studentReport = await (await get('/reports/students', actor)).json();
  assert.equal(studentReport.rows[0].total_valid_payments, '200.00');
  assert.equal(studentReport.rows[0].outstanding_balance, '1000.00');

  const collectionReport = await (await get('/reports/fee-collection', cashier)).json();
  assert.equal(collectionReport.summary.validCollectionTotal, '200.00');
  assert.equal(collectionReport.summary.reversedCount, 1);

  const duesReport = await (await get('/reports/outstanding-dues', actor)).json();
  assert.equal(duesReport.summary.totalOutstanding, '1000.00');
  assert.equal(duesReport.rows.length, 10);

  const txReport = await (await get('/reports/payment-transactions', actor)).json();
  assert.equal(txReport.rows.length, 2);
  assert.equal(txReport.summary.validTotal, '200.00');

  // Statement PDF downloads
  const selfStmt = await get(`/me/statement/${assignmentId}`, student);
  assert.equal(selfStmt.status, 200);
  assert.equal(Buffer.from(await selfStmt.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  const staffStmt = await get(`/students/1/statement/${assignmentId}`, cashier);
  assert.equal(staffStmt.status, 200);
  assert.equal(Buffer.from(await staffStmt.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  // Wrong assignment returns 404
  assert.equal((await get('/me/statement/9999', student)).status, 404);
});

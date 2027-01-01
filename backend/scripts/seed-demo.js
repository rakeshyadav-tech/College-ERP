import { randomUUID } from 'node:crypto';
import { input, password } from '@inquirer/prompts';
import mysql from 'mysql2/promise';
import { readStudentKey, encryptStudentField } from '../student-key.js';
import { issueTemporaryPassword } from '../temporary-password.js';
import { createAssignment } from '../fee-schedule.js';

function monthsAgoISO(months) {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export async function seedDemoData(db, key) {
  const [[admin]] = await db.execute("SELECT user_id FROM users WHERE role = 'Admin' ORDER BY user_id LIMIT 1");
  if (!admin) {
    throw new Error('Create the first Admin first with: npm --prefix backend run setup:admin');
  }
  const actorId = admin.user_id;

  const [[existingCourse]] = await db.execute("SELECT course_id FROM courses WHERE course_name = 'BSc CSIT (Demo)' LIMIT 1");
  if (existingCourse) {
    throw new Error('Demo data already exists (BSc CSIT (Demo) found). Seed script refused to duplicate records.');
  }

  const createdCredentials = [];
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Sample Courses
    const [csit] = await conn.execute(
      "INSERT INTO courses (course_name, duration_months) VALUES ('BSc CSIT (Demo)', 48)"
    );
    const [bba] = await conn.execute(
      "INSERT INTO courses (course_name, duration_months) VALUES ('BBA (Demo)', 48)"
    );
    await conn.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
       VALUES (?, 'course_created', 'courses', ?, 'Demo seed created BSc CSIT (Demo)'),
              (?, 'course_created', 'courses', ?, 'Demo seed created BBA (Demo)')`,
      [actorId, csit.insertId, actorId, bba.insertId]
    );

    // 2. Sample Fee Structures (12 installments each, whole NPR)
    const [csitPlan] = await conn.execute(
      "INSERT INTO course_fee_structures (course_id, academic_year, version_no, total_fee) VALUES (?, '2026/27', 1, 100000)",
      [csit.insertId]
    );
    const [bbaPlan] = await conn.execute(
      "INSERT INTO course_fee_structures (course_id, academic_year, version_no, total_fee) VALUES (?, '2026/27', 1, 120000)",
      [bba.insertId]
    );
    await conn.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
       VALUES (?, 'fee_structure_created', 'course_fee_structures', ?, 'Demo seed created CSIT 2026/27 v1'),
              (?, 'fee_structure_created', 'course_fee_structures', ?, 'Demo seed created BBA 2026/27 v1')`,
      [actorId, csitPlan.insertId, actorId, bbaPlan.insertId]
    );

    // 3. Sample Accountant account
    const accountantUsername = 'demo_accountant';
    const accCreds = await issueTemporaryPassword();
    const [accUser] = await conn.execute(
      "INSERT INTO users (username, password_hash, role, must_change_password) VALUES (?, ?, 'Accountant', TRUE)",
      [accountantUsername, accCreds.hash]
    );
    await conn.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
       VALUES (?, 'user_created', 'users', ?, 'Demo seed created Accountant account')`,
      [actorId, accUser.insertId]
    );
    createdCredentials.push({ role: 'Accountant', username: accountantUsername, temporaryPassword: accCreds.temporaryPassword });

    // 4. Sample Students with AES-256-GCM encrypted PII, logins & 12 monthly installments
    const firstDue = monthsAgoISO(3);
    const today = todayISO();
    const demoStudents = [
      {
        registrationNo: 'DEMO-CSIT-001',
        firstName: 'Aarav', lastName: 'Sharma', gender: 'Male',
        birthDate: '2006-04-12', phone: '9841000001', email: 'aarav.demo@example.com',
        address: 'Putalisadak, Kathmandu', guardianName: 'Ramesh Sharma', guardianPhone: '9841000011',
        courseId: csit.insertId, planId: csitPlan.insertId, totalFee: '100000'
      },
      {
        registrationNo: 'DEMO-BBA-001',
        firstName: 'Sita', lastName: 'Gurung', gender: 'Female',
        birthDate: '2006-09-21', phone: '9851000002', email: 'sita.demo@example.com',
        address: 'Lakeside, Pokhara', guardianName: 'Hari Gurung', guardianPhone: '9851000022',
        courseId: bba.insertId, planId: bbaPlan.insertId, totalFee: '120000'
      }
    ];

    const studentAssignments = [];
    for (const s of demoStudents) {
      const [studentRes] = await conn.execute(
        `INSERT INTO students (registration_no, first_name, last_name, gender, date_of_birth, phone, address, email,
         guardian_name, guardian_phone, enrollment_date, course_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.registrationNo, s.firstName, s.lastName, s.gender,
          encryptStudentField(s.birthDate, key),
          encryptStudentField(s.phone, key),
          encryptStudentField(s.address, key),
          s.email, s.guardianName,
          encryptStudentField(s.guardianPhone, key),
          firstDue, s.courseId
        ]
      );
      const stuCreds = await issueTemporaryPassword();
      const [userRes] = await conn.execute(
        "INSERT INTO users (username, password_hash, role, student_id, must_change_password) VALUES (?, ?, 'Student', ?, TRUE)",
        [s.registrationNo, stuCreds.hash, studentRes.insertId]
      );
      const assignmentId = await createAssignment(
        conn, studentRes.insertId, s.planId,
        { total_fee: s.totalFee, installment_count: 12 }, firstDue
      );
      await conn.execute(
        'UPDATE fee_assignments SET assigned_date = ? WHERE fee_assignment_id = ?',
        [firstDue, assignmentId]
      );
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
         VALUES (?, 'student_registered', 'students', ?, 'Demo seed registered student'),
                (?, 'user_created', 'users', ?, 'Demo seed created student login'),
                (?, 'fee_assigned', 'fee_assignments', ?, 'Demo seed assigned fee plan')`,
        [actorId, studentRes.insertId, actorId, userRes.insertId, actorId, assignmentId]
      );
      createdCredentials.push({ role: 'Student', username: s.registrationNo, temporaryPassword: stuCreds.temporaryPassword });
      studentAssignments.push({ studentId: studentRes.insertId, assignmentId });
    }

    // 5. Sample Scholarship Adjustment on first student (NPR 10,000 oldest-outstanding-first)
    const firstStudent = studentAssignments[0];
    const [firstInsts] = await conn.execute(
      'SELECT installment_id, amount_due FROM installments WHERE fee_assignment_id = ? ORDER BY due_date, installment_id',
      [firstStudent.assignmentId]
    );
    const [adj] = await conn.execute(
      `INSERT INTO fee_adjustments (fee_assignment_id, adjustment_type, amount, reason, approved_by)
       VALUES (?, 'Scholarship', 10000, 'Demo merit scholarship', ?)`,
      [firstStudent.assignmentId, actorId]
    );
    let adjRem = 10000;
    for (const inst of firstInsts) {
      const due = Number(inst.amount_due);
      const take = Math.min(due, adjRem);
      if (take > 0) {
        await conn.execute(
          'INSERT INTO adjustment_allocations (adjustment_id, installment_id, allocated_amount) VALUES (?, ?, ?)',
          [adj.insertId, inst.installment_id, take]
        );
        adjRem -= take;
      }
      if (!adjRem) break;
    }
    await conn.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, new_values)
       VALUES (?, 'adjustment_approved', 'fee_adjustments', ?, 'Demo seed approved merit scholarship', ?)`,
      [actorId, adj.insertId, JSON.stringify({ amount: '10000', adjustmentType: 'Scholarship' })]
    );

    // 6. Sample Payment on second student (NPR 15,000 Cash covering Inst #1 and partial Inst #2)
    const secondStudent = studentAssignments[1];
    const [secondInsts] = await conn.execute(
      'SELECT installment_id, amount_due FROM installments WHERE fee_assignment_id = ? ORDER BY due_date, installment_id',
      [secondStudent.assignmentId]
    );
    const receiptNumber = `ERP-DEMO-${randomUUID()}`;
    const [payment] = await conn.execute(
      `INSERT INTO payments (student_id, amount, payment_date, payment_method, receipt_number, recorded_by)
       VALUES (?, 15000, ?, 'Cash', ?, ?)`,
      [secondStudent.studentId, today, receiptNumber, accUser.insertId]
    );
    let payRem = 15000;
    for (const inst of secondInsts) {
      const due = Number(inst.amount_due);
      const take = Math.min(due, payRem);
      if (take > 0) {
        await conn.execute(
          'INSERT INTO payment_allocations (payment_id, installment_id, allocated_amount) VALUES (?, ?, ?)',
          [payment.insertId, inst.installment_id, take]
        );
        payRem -= take;
      }
      if (!payRem) break;
    }
    await conn.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
       VALUES (?, 'payment_recorded', 'payments', ?, 'Demo seed recorded sample cash payment')`,
      [accUser.insertId, payment.insertId]
    );

    await conn.commit();
    return { createdCredentials, receiptNumber };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function main() {
  if (!process.stdin.isTTY) throw new Error('Run seed:demo in an interactive terminal.');
  const key = await readStudentKey();
  const user = await input({ message: 'MySQL username:', default: 'erp_dev' });
  const dbPassword = await password({ message: 'MySQL password:' });
  const db = await mysql.createPool({ host: '127.0.0.1', database: 'college_erp', user, password: dbPassword });
  try {
    const result = await seedDemoData(db, key);
    console.log('\nDemo data seeded successfully. Temporary passwords (shown once):');
    for (const cred of result.createdCredentials) {
      console.log(`  [${cred.role}] username=${cred.username} | temporaryPassword=${cred.temporaryPassword}`);
    }
    console.log(`Sample receipt number: ${result.receiptNumber}`);
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  main().catch(error => {
    console.error('Demo seed failed:', error.code ?? error.message);
    process.exitCode = 1;
  });
}

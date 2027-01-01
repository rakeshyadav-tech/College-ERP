import express from 'express';
import { issueTemporaryPassword } from './temporary-password.js';
import { z } from 'zod';
import { readStudentKey, encryptStudentField, decryptStudentField } from './student-key.js';
import { createAssignment } from './fee-schedule.js';

const text = max => z.string().trim().min(1).max(max);
const date = z.iso.date().refine(value => value >= '1000-01-01');
const mobile = z.string().trim().regex(/^9[678]\d{8}$/);
const positiveId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(n => n <= 2147483647);

const input = z.object({
  registrationNo: text(255), firstName: text(255), lastName: text(255), gender: text(64),
  birthDate: date, phone: mobile, address: text(8192), email: z.email().max(254).optional(),
  guardianName: text(255), guardianPhone: mobile, enrollmentDate: date,
  firstDueDate: date.refine(value => value <= '9999-01-31'),
  courseId: z.number().int().positive(), planId: z.number().int().positive()
}).strict();

const updateInput = z.object({
  firstName: text(255), lastName: text(255), gender: text(64),
  birthDate: date, phone: mobile, address: text(8192),
  email: z.union([z.email().max(254), z.literal(''), z.null()]).optional(),
  guardianName: text(255), guardianPhone: mobile
}).strict();

const listQuery = z.object({
  q: z.string().trim().max(255).optional(),
  status: z.enum(['active', 'inactive', 'all']).optional(),
  courseId: positiveId.optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).refine(n => n <= 100).optional(),
  before: positiveId.optional()
}).strict();

const statusInput = z.object({ isActive: z.boolean() }).strict();

function decryptProfile(row, key) {
  return {
    student_id: row.student_id,
    registration_no: row.registration_no,
    first_name: row.first_name,
    last_name: row.last_name,
    date_of_birth: decryptStudentField(row.date_of_birth, key),
    gender: row.gender,
    phone: decryptStudentField(row.phone, key),
    email: row.email,
    address: decryptStudentField(row.address, key),
    guardian_name: row.guardian_name,
    guardian_phone: decryptStudentField(row.guardian_phone, key),
    course_id: row.course_id,
    course_name: row.course_name,
    enrollment_date: row.enrollment_date,
    is_active: Boolean(row.is_active),
    ...(row.user_id !== undefined ? {
      user_id: row.user_id,
      username: row.username,
      user_active: row.user_active === null ? null : Boolean(row.user_active),
      must_change_password: row.must_change_password === null ? null : Boolean(row.must_change_password)
    } : {})
  };
}

function requireStaff(req, res, next) {
  const { role, mustChangePassword } = res.locals.account;
  if (!['Admin', 'Accountant'].includes(role) || mustChangePassword) {
    return res.status(403).json({ error: 'A permanent Admin or Accountant login is required.' });
  }
  next();
}

function requirePermanentAdmin(req, res, next) {
  if (res.locals.account.role !== 'Admin' || res.locals.account.mustChangePassword) {
    return res.status(403).json({ error: 'A permanent Admin login is required.' });
  }
  next();
}

async function loadKeyOrRespond(res) {
  try {
    return await readStudentKey();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    res.status(503).json({ error: 'Student data key missing. Restore your key, or run setup:student-key for a new installation.' });
    return null;
  }
}

export async function studentProfile(db, req, res) {
  const { role, mustChangePassword } = res.locals.account;
  if (role !== 'Student' || mustChangePassword) {
    return res.status(403).json({ error: 'Sign in with a permanent Student password to view your profile.' });
  }
  const key = await loadKeyOrRespond(res);
  if (!key) return;
  const [[row]] = await db.execute(
    `SELECT s.student_id, s.registration_no, s.first_name, s.last_name, s.date_of_birth, s.gender,
            s.phone, s.email, s.address, s.guardian_name, s.guardian_phone,
            s.course_id, c.course_name, DATE_FORMAT(s.enrollment_date, '%Y-%m-%d') AS enrollment_date, s.is_active
     FROM users u
     JOIN students s ON s.student_id = u.student_id
     JOIN courses c ON c.course_id = s.course_id
     WHERE u.user_id = ?`,
    [req.session.userId]
  );
  if (!row) return res.status(404).json({ error: 'Student profile not found.' });
  res.json(decryptProfile(row, key));
}

export function registrationRoutes(db) {
  const router = express.Router();

  router.get('/', requireStaff, async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid student search filter.' });
    const { q, status = 'all', courseId, limit = 50, before } = parsed.data;
    const conditions = [];
    const params = [];
    if (status === 'active') conditions.push('s.is_active = TRUE');
    else if (status === 'inactive') conditions.push('s.is_active = FALSE');
    if (courseId) {
      conditions.push('s.course_id = ?');
      params.push(courseId);
    }
    if (q) {
      conditions.push('(s.registration_no LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (before) {
      conditions.push('s.student_id < ?');
      params.push(before);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await db.execute(
      `SELECT s.student_id, s.registration_no, s.first_name, s.last_name, s.gender,
              s.email, s.guardian_name, s.course_id, c.course_name,
              DATE_FORMAT(s.enrollment_date, '%Y-%m-%d') AS enrollment_date, s.is_active
       FROM students s JOIN courses c ON c.course_id = s.course_id
       ${where} ORDER BY s.student_id DESC LIMIT ${limit + 1}`,
      params
    );
    res.json({
      students: rows.slice(0, limit).map(row => ({ ...row, is_active: Boolean(row.is_active) })),
      next: rows.length > limit ? rows[limit - 1].student_id : null
    });
  });

  router.get('/:id', requireStaff, async (req, res) => {
    const idParsed = positiveId.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: 'Invalid student ID.' });
    const key = await loadKeyOrRespond(res);
    if (!key) return;
    const [[row]] = await db.execute(
      `SELECT s.student_id, s.registration_no, s.first_name, s.last_name, s.date_of_birth, s.gender,
              s.phone, s.email, s.address, s.guardian_name, s.guardian_phone,
              s.course_id, c.course_name, DATE_FORMAT(s.enrollment_date, '%Y-%m-%d') AS enrollment_date, s.is_active,
              u.user_id, u.username, u.is_active AS user_active, u.must_change_password
       FROM students s
       JOIN courses c ON c.course_id = s.course_id
       LEFT JOIN users u ON u.student_id = s.student_id
       WHERE s.student_id = ?`,
      [idParsed.data]
    );
    if (!row) return res.status(404).json({ error: 'Student not found.' });
    res.json(decryptProfile(row, key));
  });

  router.post('/', requirePermanentAdmin, express.json({ limit: '64kb' }), async (req, res) => {
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: `Invalid registration field: ${parsed.error.issues[0].path.join('.') || 'request'}. Check required fields, dates and mobile numbers.` });
    const s = parsed.data;
    const key = await loadKeyOrRespond(res);
    if (!key) return;
    const { temporaryPassword, hash } = await issueTemporaryPassword();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[plan]] = await conn.execute(
        `SELECT f.total_fee, f.installment_count FROM course_fee_structures f JOIN courses c ON c.course_id=f.course_id
         WHERE f.fee_structure_id=? AND c.course_id=? AND f.is_active=1 AND c.is_active=1 AND f.total_fee>0 FOR SHARE`,
        [s.planId, s.courseId]
      );
      if (!plan) {
        await conn.rollback();
        return res.status(409).json({ error: 'Choose an active fee plan with a positive fee belonging to the selected course.' });
      }
      const [student] = await conn.execute(
        `INSERT INTO students (registration_no,first_name,last_name,gender,date_of_birth,phone,address,email,
         guardian_name,guardian_phone,enrollment_date,course_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [s.registrationNo,s.firstName,s.lastName,s.gender,encryptStudentField(s.birthDate,key),encryptStudentField(s.phone,key),
          encryptStudentField(s.address,key),s.email ?? null,s.guardianName,encryptStudentField(s.guardianPhone,key),s.enrollmentDate,s.courseId]
      );
      const [user] = await conn.execute(
        "INSERT INTO users (username,password_hash,role,student_id,must_change_password) VALUES (?,?,'Student',?,TRUE)",
        [s.registrationNo, hash, student.insertId]
      );
      const assignmentId = await createAssignment(conn, student.insertId, s.planId, plan, s.firstDueDate);
      await conn.execute(
        `INSERT INTO audit_logs (user_id,action,entity_type,entity_id,description) VALUES
         (?,'student_registered','students',?,'Admin registered student'),
         (?,'user_created','users',?,'Student login created at registration'),
         (?,'fee_assigned','fee_assignments',?,'Fee assigned with twelve installments')`,
        [req.session.userId,student.insertId,req.session.userId,user.insertId,req.session.userId,assignmentId]
      );
      await conn.commit();
      res.status(201).json({ studentId: student.insertId, username: s.registrationNo, temporaryPassword });
    } catch (error) {
      await conn.rollback();
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'The registration number or login username already exists.' });
      throw error;
    } finally {
      conn.release();
    }
  });

  router.patch('/:id', requirePermanentAdmin, express.json({ limit: '64kb' }), async (req, res) => {
    const idParsed = positiveId.safeParse(req.params.id);
    const bodyParsed = updateInput.safeParse(req.body);
    if (!idParsed.success || !bodyParsed.success) {
      const detail = !bodyParsed.success ? bodyParsed.error.issues[0].path.join('.') || 'request' : 'id';
      return res.status(400).json({ error: `Invalid student update field: ${detail}. Check required fields, dates and mobile numbers.` });
    }
    const key = await loadKeyOrRespond(res);
    if (!key) return;
    const s = bodyParsed.data;
    const email = s.email ? s.email : null;
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[old]] = await conn.execute(
        `SELECT first_name, last_name, gender, email, guardian_name,
                date_of_birth, phone, address, guardian_phone
         FROM students WHERE student_id = ? FOR UPDATE`,
        [idParsed.data]
      );
      if (!old) {
        await conn.rollback();
        return res.status(404).json({ error: 'Student not found.' });
      }
      const oldValues = {
        first_name: old.first_name, last_name: old.last_name,
        gender: old.gender, email: old.email, guardian_name: old.guardian_name
      };
      const newValues = {
        first_name: s.firstName, last_name: s.lastName,
        gender: s.gender, email, guardian_name: s.guardianName
      };
      const encryptedChanges = [];
      if (decryptStudentField(old.date_of_birth, key) !== s.birthDate) encryptedChanges.push('date_of_birth');
      if (decryptStudentField(old.phone, key) !== s.phone) encryptedChanges.push('phone');
      if (decryptStudentField(old.address, key) !== s.address) encryptedChanges.push('address');
      if (decryptStudentField(old.guardian_phone, key) !== s.guardianPhone) encryptedChanges.push('guardian_phone');

      const plainChanged = Object.keys(newValues).some(k => oldValues[k] !== newValues[k]);
      if (plainChanged || encryptedChanges.length) {
        await conn.execute(
          `UPDATE students
           SET first_name = ?, last_name = ?, gender = ?, date_of_birth = ?,
               phone = ?, email = ?, address = ?, guardian_name = ?, guardian_phone = ?
           WHERE student_id = ?`,
          [
            s.firstName, s.lastName, s.gender, encryptStudentField(s.birthDate, key),
            encryptStudentField(s.phone, key), email, encryptStudentField(s.address, key),
            s.guardianName, encryptStudentField(s.guardianPhone, key), idParsed.data
          ]
        );
        for (const field of encryptedChanges) {
          oldValues[field] = '[redacted]';
          newValues[field] = '[updated]';
        }
        await conn.execute(
          `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, old_values, new_values)
           VALUES (?, 'student_updated', 'students', ?, 'Admin updated student record', ?, ?)`,
          [req.session.userId, idParsed.data, JSON.stringify(oldValues), JSON.stringify(newValues)]
        );
      }
      await conn.commit();
      res.sendStatus(204);
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  });

  router.patch('/:id/status', requirePermanentAdmin, express.json({ limit: '8kb' }), async (req, res) => {
    const idParsed = positiveId.safeParse(req.params.id);
    const bodyParsed = statusInput.safeParse(req.body);
    if (!idParsed.success || !bodyParsed.success) {
      return res.status(400).json({ error: 'Invalid student ID or active status.' });
    }
    const nextActive = bodyParsed.data.isActive;
    const nextFlag = nextActive ? 1 : 0;
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[student]] = await conn.execute(
        'SELECT student_id, is_active FROM students WHERE student_id = ? FOR UPDATE',
        [idParsed.data]
      );
      if (!student) {
        await conn.rollback();
        return res.status(404).json({ error: 'Student not found.' });
      }
      const [[user]] = await conn.execute(
        'SELECT user_id, is_active FROM users WHERE student_id = ? FOR UPDATE',
        [idParsed.data]
      );
      const studentChanged = Number(Boolean(student.is_active)) !== nextFlag;
      const userChanged = user && Number(Boolean(user.is_active)) !== nextFlag;
      if (studentChanged) {
        await conn.execute('UPDATE students SET is_active = ? WHERE student_id = ?', [nextFlag, idParsed.data]);
        await conn.execute(
          `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, old_values, new_values)
           VALUES (?, ?, 'students', ?, ?, ?, ?)`,
          [
            req.session.userId,
            nextActive ? 'student_activated' : 'student_deactivated',
            idParsed.data,
            nextActive ? 'Admin activated a student' : 'Admin deactivated a student',
            JSON.stringify({ is_active: Boolean(student.is_active) }),
            JSON.stringify({ is_active: nextActive })
          ]
        );
      }
      if (userChanged) {
        await conn.execute('UPDATE users SET is_active = ? WHERE user_id = ?', [nextFlag, user.user_id]);
        await conn.execute(
          `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, old_values, new_values)
           VALUES (?, ?, 'users', ?, ?, ?, ?)`,
          [
            req.session.userId,
            nextActive ? 'user_activated' : 'user_deactivated',
            user.user_id,
            nextActive ? 'Student login activated with student profile' : 'Student login deactivated with student profile',
            JSON.stringify({ is_active: Boolean(user.is_active) }),
            JSON.stringify({ is_active: nextActive })
          ]
        );
      }
      await conn.commit();
      res.sendStatus(204);
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  });

  return router;
}

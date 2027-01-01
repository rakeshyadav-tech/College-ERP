import express from 'express';
import { z } from 'zod';
import { issueTemporaryPassword } from './temporary-password.js';

const positiveId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(n => n <= 2147483647);
const listQuery = z.object({
  role: z.enum(['Admin', 'Accountant', 'Student']).optional(),
  status: z.enum(['active', 'inactive', 'all']).optional(),
  q: z.string().trim().max(255).optional()
}).strict();
const createUserInput = z.object({
  username: z.string().trim().min(1).max(255),
  role: z.enum(['Admin', 'Accountant'])
}).strict();
const statusInput = z.object({ isActive: z.boolean() }).strict();

export function userRoutes(db) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid user filter.' });
    const { role, status = 'all', q } = parsed.data;
    const conditions = [];
    const params = [];
    if (role) {
      conditions.push('u.role = ?');
      params.push(role);
    }
    if (status === 'active') conditions.push('u.is_active = TRUE');
    else if (status === 'inactive') conditions.push('u.is_active = FALSE');
    if (q) {
      conditions.push('u.username LIKE ?');
      params.push(`%${q}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await db.execute(
      `SELECT u.user_id, u.username, u.role, u.student_id, s.registration_no,
              u.is_active, u.must_change_password,
              DATE_FORMAT(u.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM users u LEFT JOIN students s ON s.student_id = u.student_id
       ${where} ORDER BY u.user_id DESC`,
      params
    );
    res.json(rows);
  });

  router.post('/', express.json({ limit: '8kb' }), async (req, res) => {
    const parsed = createUserInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Supply a nonblank username (max 255 characters) and role Admin or Accountant.' });
    }
    const { username, role } = parsed.data;
    const { temporaryPassword, hash } = await issueTemporaryPassword();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [user] = await conn.execute(
        'INSERT INTO users (username, password_hash, role, must_change_password) VALUES (?, ?, ?, TRUE)',
        [username, hash, role]
      );
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, new_values)
         VALUES (?, 'user_created', 'users', ?, ?, ?)`,
        [req.session.userId, user.insertId, `Admin created an ${role} account`, JSON.stringify({ username, role, is_active: true })]
      );
      await conn.commit();
      res.status(201).json({ user_id: user.insertId, username, role, temporaryPassword });
    } catch (error) {
      await conn.rollback();
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This login username is already in use.' });
      throw error;
    } finally {
      conn.release();
    }
  });

  router.patch('/:id/status', express.json({ limit: '8kb' }), async (req, res) => {
    const idParsed = positiveId.safeParse(req.params.id);
    const bodyParsed = statusInput.safeParse(req.body);
    if (!idParsed.success || !bodyParsed.success) {
      return res.status(400).json({ error: 'Invalid user ID or active status.' });
    }
    const targetId = idParsed.data;
    const nextActive = bodyParsed.data.isActive;
    if (targetId === req.session.userId && !nextActive) {
      return res.status(409).json({ error: 'You cannot deactivate your own active Admin account.' });
    }
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[user]] = await conn.execute(
        'SELECT user_id, username, role, student_id, is_active FROM users WHERE user_id = ? FOR UPDATE',
        [targetId]
      );
      if (!user) {
        await conn.rollback();
        return res.status(404).json({ error: 'User not found.' });
      }
      if (user.role === 'Student') {
        await conn.rollback();
        return res.status(409).json({ error: 'Manage Student account status through Student activation or deactivation.' });
      }
      if (!nextActive && user.role === 'Admin' && user.is_active) {
        const [activeAdmins] = await conn.execute(
          "SELECT user_id FROM users WHERE role = 'Admin' AND is_active = TRUE FOR UPDATE"
        );
        if (activeAdmins.length <= 1) {
          await conn.rollback();
          return res.status(409).json({ error: 'At least one active Admin account must remain.' });
        }
      }
      const nextFlag = nextActive ? 1 : 0;
      if (Number(Boolean(user.is_active)) !== nextFlag) {
        await conn.execute('UPDATE users SET is_active = ? WHERE user_id = ?', [nextFlag, targetId]);
        await conn.execute(
          `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, old_values, new_values)
           VALUES (?, ?, 'users', ?, ?, ?, ?)`,
          [
            req.session.userId,
            nextActive ? 'user_activated' : 'user_deactivated',
            targetId,
            nextActive ? 'Admin activated a user account' : 'Admin deactivated a user account',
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

  router.post('/:id/reset-password', async (req, res) => {
    const idParsed = positiveId.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: 'Invalid user ID.' });
    const targetId = idParsed.data;
    if (targetId === req.session.userId) {
      return res.status(409).json({ error: 'You cannot issue a temporary password reset for your own signed-in account.' });
    }
    const { temporaryPassword, hash } = await issueTemporaryPassword();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[user]] = await conn.execute(
        'SELECT user_id, username, role, is_active FROM users WHERE user_id = ? FOR UPDATE',
        [targetId]
      );
      if (!user) {
        await conn.rollback();
        return res.status(404).json({ error: 'User not found.' });
      }
      await conn.execute(
        'UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE user_id = ?',
        [hash, targetId]
      );
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
         VALUES (?, 'password_reset', 'users', ?, 'Admin issued a temporary password reset')`,
        [req.session.userId, targetId]
      );
      await conn.commit();
      res.json({ user_id: user.user_id, username: user.username, role: user.role, temporaryPassword });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  });

  return router;
}

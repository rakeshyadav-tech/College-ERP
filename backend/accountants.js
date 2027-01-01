import express from 'express';
import { z } from 'zod';
import { issueTemporaryPassword } from './temporary-password.js';

const accountantInput = z.object({ username: z.string().trim().min(1).max(255) }).strict();

export function accountantRoutes(db) {
  const router = express.Router();
  router.post('/', express.json({ limit: '8kb' }), async (req, res) => {
    const parsed = accountantInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Supply only a nonblank username of at most 255 characters.' });
    const { username } = parsed.data;
    const { temporaryPassword, hash } = await issueTemporaryPassword();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [user] = await conn.execute(
        "INSERT INTO users (username, password_hash, role, must_change_password) VALUES (?, ?, 'Accountant', TRUE)",
        [username, hash]
      );
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
         VALUES (?, 'user_created', 'users', ?, 'Admin created an Accountant account')`,
        [req.session.userId, user.insertId]
      );
      await conn.commit();
      res.status(201).json({ username, temporaryPassword });
    } catch (error) {
      await conn.rollback();
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This login username is already in use.' });
      throw error;
    } finally {
      conn.release();
    }
  });
  return router;
}

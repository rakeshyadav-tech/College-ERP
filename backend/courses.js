import express from 'express';
import { z } from 'zod';

const courseInput = z.object({
  courseName: z.string().trim().min(1).max(255),
  durationMonths: z.number().int().positive().max(2147483647)
}).strict();

export function courseRoutes(db) {
  const router = express.Router();
  router.get('/', async (req, res) => {
    const [rows] = await db.execute(
      'SELECT course_id, course_name, duration_months, is_active FROM courses ORDER BY course_name'
    );
    res.json(rows);
  });
  router.post('/', express.json({ limit: '8kb' }), async (req, res) => {
    const parsed = courseInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a course name (1–255 characters) and a positive whole number of months within the database range.' });
    }
    const { courseName, durationMonths } = parsed.data;
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute(
        'INSERT INTO courses (course_name, duration_months) VALUES (?, ?)', [courseName, durationMonths]
      );
      await connection.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, new_values)
         VALUES (?, 'course_created', 'courses', ?, 'Admin created a course', ?)`,
        [req.session.userId, result.insertId, JSON.stringify({ course_name: courseName, duration_months: durationMonths, is_active: true })]
      );
      await connection.commit();
      res.status(201).json({ course_id: result.insertId });
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A course with that name already exists.' });
      throw error;
    } finally {
      connection.release();
    }
  });
  router.patch('/:id', express.json({ limit: '8kb' }), async (req, res) => {
    const id = Number(req.params.id);
    if (!/^[1-9]\d*$/.test(req.params.id) || id > 2147483647) {
      return res.status(400).json({ error: 'Invalid course ID.' });
    }
    const parsed = z.union([courseInput, z.object({ isActive: z.literal(false) }).strict()]).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Supply a valid course name and duration, or deactivate the course.' });
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [[old]] = await connection.execute(
        'SELECT course_name, duration_months, is_active FROM courses WHERE course_id = ? FOR UPDATE', [id]
      );
      if (!old) {
        await connection.rollback();
        return res.status(404).json({ error: 'Course not found.' });
      }
      const deactivate = 'isActive' in parsed.data;
      const next = deactivate ? { ...old, is_active: 0 }
        : { ...old, course_name: parsed.data.courseName, duration_months: parsed.data.durationMonths };
      if (next.course_name !== old.course_name || next.duration_months !== old.duration_months || next.is_active !== old.is_active) {
        await connection.execute('UPDATE courses SET course_name = ?, duration_months = ?, is_active = ? WHERE course_id = ?',
          [next.course_name, next.duration_months, next.is_active, id]);
        await connection.execute(
          `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, old_values, new_values)
           VALUES (?, ?, 'courses', ?, ?, ?, ?)`,
          [req.session.userId, deactivate ? 'course_deactivated' : 'course_updated', id,
            deactivate ? 'Admin deactivated a course' : 'Admin updated a course', JSON.stringify(old), JSON.stringify(next)]
        );
      }
      await connection.commit();
      res.sendStatus(204);
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A course with that name already exists.' });
      throw error;
    } finally {
      connection.release();
    }
  });
  return router;
}

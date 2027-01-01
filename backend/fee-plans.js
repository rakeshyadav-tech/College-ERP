import express from 'express';
import { z } from 'zod';

const planInput = z.object({
  courseId: z.number().int().positive().max(2147483647),
  academicYear: z.string().trim().min(1).max(32),
  totalFee: z.string().regex(/^[0-9]{1,10}$/).refine(value => Number(value) > 0)
}).strict();

export function feePlanRoutes(db) {
  const router = express.Router();
  router.get('/', async (req, res) => {
    const [plans] = await db.execute(
      `SELECT f.fee_structure_id, c.course_id, c.is_active AS course_active, c.course_name, f.academic_year, f.version_no,
              f.total_fee, f.installment_count, f.is_active
       FROM course_fee_structures f JOIN courses c ON c.course_id = f.course_id
       ORDER BY c.course_name, f.academic_year DESC, f.version_no DESC`
    );
    res.json(plans);
  });
  router.post('/', express.json({ limit: '8kb' }), async (req, res) => {
    const parsed = planInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose a course, enter an academic year (up to 32 characters), and enter a positive whole-rupee fee (maximum 10 digits).' });
    const { courseId, academicYear, totalFee } = parsed.data;
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      // Serialize version allocation with other plan creations and course deactivation.
      const [[course]] = await conn.execute('SELECT is_active FROM courses WHERE course_id = ? FOR UPDATE', [courseId]);
      if (!course || !course.is_active) {
        await conn.rollback();
        return res.status(409).json({ error: 'This course is no longer available for new fee plans.' });
      }
      const [[row]] = await conn.execute(
        'SELECT COALESCE(MAX(version_no), 0) + 1 AS version FROM course_fee_structures WHERE course_id = ? AND academic_year = ?',
        [courseId, academicYear]
      );
      const [created] = await conn.execute(
        'INSERT INTO course_fee_structures (course_id, academic_year, version_no, total_fee) VALUES (?, ?, ?, ?)',
        [courseId, academicYear, row.version, totalFee]
      );
      await conn.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, new_values)
         VALUES (?, 'fee_structure_created', 'course_fee_structures', ?, 'Admin created a fee plan version', ?)`,
        [req.session.userId, created.insertId, JSON.stringify({ course_id: courseId, academic_year: academicYear, version_no: row.version, total_fee: totalFee })]
      );
      await conn.commit();
      res.status(201).json({ fee_structure_id: created.insertId, version_no: row.version });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  });
  router.patch('/:id', express.json({ limit: '8kb' }), async (req, res) => {
    const id = Number(req.params.id);
    if (!/^[1-9]\d*$/.test(req.params.id) || id > 2147483647) {
      return res.status(400).json({ error: 'Invalid fee plan ID.' });
    }
    const parsed = z.object({ isActive: z.literal(false) }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Only deactivation ({ isActive: false }) is allowed for fee plans.' });
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[old]] = await conn.execute(
        'SELECT fee_structure_id, course_id, academic_year, version_no, total_fee, is_active FROM course_fee_structures WHERE fee_structure_id = ? FOR UPDATE',
        [id]
      );
      if (!old) {
        await conn.rollback();
        return res.status(404).json({ error: 'Fee plan not found.' });
      }
      if (old.is_active) {
        await conn.execute('UPDATE course_fee_structures SET is_active = FALSE WHERE fee_structure_id = ?', [id]);
        await conn.execute(
          `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description, old_values, new_values)
           VALUES (?, 'fee_structure_deactivated', 'course_fee_structures', ?, 'Admin deactivated a fee plan version', ?, ?)`,
          [req.session.userId, id, JSON.stringify({ is_active: true }), JSON.stringify({ is_active: false })]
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

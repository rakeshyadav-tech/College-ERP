import express from 'express';
import { z } from 'zod';

const positiveId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(n => n <= 2147483647);
const dateStr = z.iso.date().refine(v => v >= '1000-01-01');
const querySchema = z.object({
  action: z.string().trim().min(1).max(128).optional(),
  entityType: z.string().trim().min(1).max(128).optional(),
  entityId: positiveId.optional(),
  userId: positiveId.optional(),
  fromDate: dateStr.optional(),
  toDate: dateStr.optional(),
  before: positiveId.optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).refine(n => n <= 100).optional()
}).strict();

export function auditLogRoutes(db) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid audit log filter.' });
    const { action, entityType, entityId, userId, fromDate, toDate, before, limit = 50 } = parsed.data;
    const conditions = [];
    const params = [];
    if (action) { conditions.push('al.action = ?'); params.push(action); }
    if (entityType) { conditions.push('al.entity_type = ?'); params.push(entityType); }
    if (entityId) { conditions.push('al.entity_id = ?'); params.push(entityId); }
    if (userId) { conditions.push('al.user_id = ?'); params.push(userId); }
    if (fromDate) { conditions.push('DATE(al.created_at) >= ?'); params.push(fromDate); }
    if (toDate) { conditions.push('DATE(al.created_at) <= ?'); params.push(toDate); }
    if (before) { conditions.push('al.audit_log_id < ?'); params.push(before); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await db.execute(
      `SELECT al.audit_log_id, al.user_id, u.username, u.role,
              al.action, al.entity_type, al.entity_id, al.description,
              al.old_values, al.new_values,
              DATE_FORMAT(al.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM audit_logs al
       JOIN users u ON u.user_id = al.user_id
       ${where}
       ORDER BY al.audit_log_id DESC
       LIMIT ${limit + 1}`,
      params
    );

    res.json({
      logs: rows.slice(0, limit),
      next: rows.length > limit ? rows[limit - 1].audit_log_id : null
    });
  });

  return router;
}

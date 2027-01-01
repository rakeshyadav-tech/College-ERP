import express from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import session from 'express-session';
import memoryStore from 'memorystore';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { courseRoutes } from './courses.js';
import { feePlanRoutes } from './fee-plans.js';
import { registrationRoutes, studentProfile } from './registration.js';
import { studentFees, studentNotifications } from './student-fees.js';
import { dashboardSummary } from './dashboard.js';
import { reportRoutes } from './reports.js';
import { sendFeeStatement, studentAssignmentsList } from './statements.js';
import { auditLogRoutes } from './audit-logs.js';
import { accountantRoutes } from './accountants.js';
import { userRoutes } from './users.js';
import { paymentRoutes } from './payments.js';
import { paymentHistoryRoutes } from './payment-history.js';
import { feeManagementRoutes } from './fee-management.js';

const passwordInput = z.string().min(1).refine(value => Buffer.byteLength(value) <= 72);
const credentials = z.object({
  username: z.string().trim().min(1).max(255),
  password: passwordInput
});
const changePassword = z.object({
  currentPassword: passwordInput,
  newPassword: passwordInput.refine(value => value.trim().length > 0)
}).refine(value => value.currentPassword !== value.newPassword);

const SessionStore = memoryStore(session);
const cookieName = 'college_erp.sid';
const cookieOptions = { httpOnly: true, sameSite: 'strict', path: '/api' };
const activeAccounts = `FROM users u LEFT JOIN students s ON s.student_id = u.student_id
  WHERE u.is_active = TRUE AND (u.role <> 'Student' OR s.is_active = TRUE)`;
const profile = account => ({
  username: account.username, role: account.role, mustChangePassword: Boolean(account.must_change_password)
});

export function createApp(db, { sessionLifetimeMs = 30 * 60 * 1000, institutionName = process.env.ERP_INSTITUTION_NAME } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (req.hostname !== '127.0.0.1' || (req.headers.origin && req.headers.origin !== `http://${req.get('host')}`)) {
      return res.status(403).json({ error: 'Use the local College ERP application.' });
    }
    next();
  });
  app.use(express.static(fileURLToPath(new URL('../frontend/public/', import.meta.url))));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, session({
    name: cookieName,
    secret: randomBytes(32).toString('hex'),
    store: new SessionStore({ checkPeriod: 60000 }),
    resave: false, saveUninitialized: false,
    cookie: { ...cookieOptions, maxAge: sessionLifetimeMs }
  }));
  async function endSession(req, res) {
    await promisify(req.session.destroy).call(req.session);
    res.clearCookie(cookieName, cookieOptions);
  }
  async function requireAccount(req, res, next) {
    if (req.session.userId && Date.now() < req.session.expiresAt) {
      const [[account]] = await db.execute(
        `SELECT u.username, u.role, u.must_change_password ${activeAccounts} AND u.user_id = ?`,
        [req.session.userId]
      );
      if (account && !(req.session.temporaryLogin && !account.must_change_password)) {
        res.locals.account = profile(account);
        return next();
      }
    }
    await endSession(req, res);
    return res.status(401).json({ error: 'Please sign in again.' });
  }
  app.post('/api/auth/login', express.json({ limit: '8kb' }), async (req, res) => {
    const parsed = credentials.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Supply a valid username and password.' });

    const { username, password } = parsed.data;
    const [[account]] = await db.execute(
      `SELECT u.user_id, u.username, u.password_hash, u.role, u.must_change_password
       ${activeAccounts} AND u.username = ?`,
      [username]
    );
    if (!account || !await bcrypt.compare(password, account.password_hash)) {
      return res.status(401).json({ error: 'Login denied. Check your credentials or contact your Admin.' });
    }
    await promisify(req.session.regenerate).call(req.session);
    req.session.userId = account.user_id;
    req.session.temporaryLogin = Boolean(account.must_change_password);
    req.session.expiresAt = Date.now() + sessionLifetimeMs;
    await promisify(req.session.save).call(req.session);
    return res.json(profile(account));
  });
  app.post('/api/auth/logout', async (req, res) => {
    await endSession(req, res);
    res.sendStatus(204);
  });
  app.post('/api/auth/change-password', requireAccount, express.json({ limit: '8kb' }), async (req, res) => {
    if (!res.locals.account.mustChangePassword) {
      return res.status(403).json({ error: 'This account does not require a temporary password change.' });
    }
    const parsed = changePassword.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Supply your current password and a different, nonblank new password (maximum 72 UTF-8 bytes).' });
    }
    const userId = req.session.userId;
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [[account]] = await connection.execute(
        `SELECT u.password_hash ${activeAccounts} AND u.user_id = ? AND u.must_change_password = TRUE FOR UPDATE`,
        [userId]
      );
      if (!account || !await bcrypt.compare(parsed.data.currentPassword, account.password_hash)) {
        await connection.rollback();
        return res.status(403).json({ error: 'Password change denied. Check your temporary password.' });
      }
      const hash = await bcrypt.hash(parsed.data.newPassword, 12);
      await connection.execute('UPDATE users SET password_hash = ?, must_change_password = FALSE WHERE user_id = ?', [hash, userId]);
      await connection.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
         VALUES (?, 'password_changed', 'users', ?, 'User replaced their temporary password')`, [userId, userId]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    await endSession(req, res);
    res.sendStatus(204);
  });
  app.get('/api/dashboard', requireAccount, (req, res) => {
    const account = res.locals.account;
    if (account.mustChangePassword) {
      return res.status(403).json({ mustChangePassword: true, error: 'Change your temporary password before accessing the dashboard.' });
    }
    res.json({ username: account.username, role: account.role, expiresAt: req.session.expiresAt });
  });
  app.get('/api/dashboard/summary', requireAccount, (req, res) => dashboardSummary(db, req, res));
  function requireAdmin(req, res, next) {
    if (res.locals.account.role !== 'Admin' || res.locals.account.mustChangePassword) {
      return res.status(403).json({ error: 'A permanent Admin login is required.' });
    }
    next();
  }
  app.use('/api/courses', requireAccount, requireAdmin, courseRoutes(db));
  app.use('/api/fee-plans', requireAccount, requireAdmin, feePlanRoutes(db));
  app.use('/api/students', requireAccount, registrationRoutes(db));
  app.get('/api/students/:id/assignments', requireAccount, (req, res) => studentAssignmentsList(db, req, res));
  app.get('/api/students/:studentId/statement/:assignmentId', requireAccount, (req, res) => {
    const { role, mustChangePassword } = res.locals.account;
    if (!['Admin', 'Accountant'].includes(role) || mustChangePassword) {
      return res.status(403).json({ error: 'A permanent Admin or Accountant login is required.' });
    }
    const sid = Number(req.params.studentId);
    if (!/^[1-9]\d{0,9}$/.test(req.params.studentId) || sid > 2147483647) {
      return res.status(400).json({ error: 'Invalid student ID.' });
    }
    return sendFeeStatement(db, institutionName, req, res, { type: 'student', id: sid }, req.params.assignmentId);
  });
  app.use('/api/users', requireAccount, requireAdmin, userRoutes(db));
  app.use('/api/accountants', requireAccount, requireAdmin, accountantRoutes(db));
  app.use('/api/payments', requireAccount, paymentRoutes(db), paymentHistoryRoutes(db, institutionName));
  app.use('/api/fee-management', requireAccount, requireAdmin, feeManagementRoutes(db));
  app.use('/api/audit-logs', requireAccount, requireAdmin, auditLogRoutes(db));
  app.use('/api/reports', requireAccount, reportRoutes(db, institutionName));
  app.get('/api/me/fees', requireAccount, (req, res) => studentFees(db, req, res));
  app.get('/api/me/statement/:assignmentId', requireAccount, (req, res) => {
    const { role, mustChangePassword } = res.locals.account;
    if (role !== 'Student' || mustChangePassword) {
      return res.status(403).json({ error: 'Sign in with a permanent Student password to download your fee statement.' });
    }
    return sendFeeStatement(db, institutionName, req, res, { type: 'user', id: req.session.userId }, req.params.assignmentId);
  });
  app.get('/api/me/notifications', requireAccount, (req, res) => studentNotifications(db, req, res));
  app.get('/api/me/profile', requireAccount, (req, res) => studentProfile(db, req, res));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err.status === 413) return res.status(413).json({ error: 'Request too large.' });
    console.error('API request failed:', err.code ?? err.name);
    return res.status(500).json({ error: 'The backend could not complete the request.' });
  });
  return app;
}

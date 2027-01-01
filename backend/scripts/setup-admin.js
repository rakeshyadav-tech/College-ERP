import { input, password } from '@inquirer/prompts';
import bcrypt from 'bcrypt';
import mysql from 'mysql2/promise';

export async function createFirstAdmin(db, username, secret) {
  username = username.trim();
  if (!username || [...username].length > 255) {
    throw new Error('Enter a nonblank username of at most 255 characters.');
  }
  if (!secret.trim() || Buffer.byteLength(secret) > 72) {
    throw new Error('Enter a nonblank password of at most 72 UTF-8 bytes (the bcrypt limit).');
  }

  await db.beginTransaction();
  try {
    const [admins] = await db.execute("SELECT user_id FROM users WHERE role = 'Admin' LIMIT 1 FOR UPDATE");
    if (admins.length) throw new Error('An Admin already exists. Setup cannot create or reset another one.');

    const hash = await bcrypt.hash(secret, 12);
    const [result] = await db.execute(
      "INSERT INTO users (username, password_hash, role, must_change_password) VALUES (?, ?, 'Admin', FALSE)",
      [username, hash]
    );
    await db.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description)
       VALUES (?, 'user_created', 'users', ?, 'First Admin created by local setup')`,
      [result.insertId, result.insertId]
    );
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  }
}

async function main() {
  if (!process.stdin.isTTY) throw new Error('Run setup in an interactive terminal for private password prompts.');
  const user = await input({ message: 'MySQL username:', default: 'erp_dev' });
  const dbPassword = await password({ message: 'MySQL password:' });
  const db = await mysql.createConnection({ host: '127.0.0.1', database: 'college_erp', user, password: dbPassword });
  try {
    const username = await input({ message: 'New ERP Admin username:' });
    const secret = await password({ message: 'Choose a new ERP Admin password (do not reuse your MySQL password):' });
    if (secret === dbPassword) throw new Error('Choose a different password for your ERP account.');
    if (secret !== await password({ message: 'Confirm ERP Admin password:' })) {
      throw new Error('The ERP passwords did not match.');
    }
    // Serialize first-run setup even if two terminals start it together.
    const [[lock]] = await db.execute("SELECT GET_LOCK('college_erp.setup_admin', 0) AS acquired");
    if (lock.acquired !== 1) throw new Error('Another setup is running or the setup lock is unavailable.');
    await createFirstAdmin(db, username, secret);
    console.log('ERP Admin created and audit entry saved.');
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  main().catch(error => {
    // MySQL errors can include SQL or supplied values; expose the code, not the query.
    console.error('Admin setup failed:', error.code ?? error.message);
    process.exitCode = 1;
  });
}

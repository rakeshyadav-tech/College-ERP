import { input, password } from '@inquirer/prompts';
import mysql from 'mysql2/promise';
import { createApp } from './app.js';

try {
  const user = await input({ message: 'MySQL username:', default: 'erp_dev' });
  const secret = await password({ message: 'MySQL password:' });
  const db = mysql.createPool({ host: '127.0.0.1', database: 'college_erp', user, password: secret });
  try {
    await db.query('SELECT 1');
    const institutionName = process.env.ERP_INSTITUTION_NAME?.trim() || (await input({
      message: 'Institution name to print on payment receipts:', validate: value => !!value.trim() || 'Enter the institution name.'
    })).trim();
    createApp(db, { institutionName }).listen(3000, '127.0.0.1', async err => {
      if (err) {
        console.error('Could not start backend:', err.code);
        await db.end();
        process.exitCode = 1;
        return;
      }
      console.log('ERP login backend ready on http://127.0.0.1:3000. Press Ctrl+C to stop.');
    });
  } catch (error) {
    await db.end();
    throw error;
  }
} catch (error) {
  console.error('Backend startup failed:', error.code ?? error.name);
  process.exitCode = 1;
}

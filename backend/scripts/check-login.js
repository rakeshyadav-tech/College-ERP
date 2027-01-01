import { input, password } from '@inquirer/prompts';

try {
  const username = await input({ message: 'ERP username:' });
  const secret = await password({ message: 'ERP password:' });
  const response = await fetch('http://127.0.0.1:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: secret }),
    redirect: 'error'
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Login check failed (HTTP ${response.status}).`);
  console.log(`Credentials accepted for ${result.username} (${result.role}).`);
  if (result.mustChangePassword) console.log('Password change required before dashboard access.');
} catch (error) {
  console.error(error.cause?.code === 'ECONNREFUSED' ? 'Start the ERP backend first.' : error.message);
  process.exitCode = 1;
}

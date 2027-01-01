import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';

export async function issueTemporaryPassword() {
  const temporaryPassword = randomBytes(18).toString('base64url');
  return { temporaryPassword, hash: await bcrypt.hash(temporaryPassword, 12) };
}

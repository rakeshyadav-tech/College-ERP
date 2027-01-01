import { homedir } from 'node:os';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

function keyLocation() {
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'college-erp');
  return { dir, file: path.join(dir, 'student-data.key') };
}

export async function readStudentKey() {
  const { file } = keyLocation();
  const key = await readFile(file);
  if (key.length !== 32) throw new Error('Invalid student data key file.');
  return key;
}

export function encryptStudentField(value, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptStudentField(blob, key) {
  const buffer = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  if (buffer.length < 28) throw new Error('Invalid encrypted student field.');
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const ciphertext = buffer.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

if (import.meta.main) {
  try {
    const { dir, file } = keyLocation();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file, randomBytes(32), { flag: 'wx', mode: 0o600 });
    console.log(`Created ${file}. Keep a secure backup; never share or replace this key.`);
  } catch (error) {
    console.error(error.code === 'EEXIST' ? 'Key already exists; it was not changed.' : `Key setup failed: ${error.code ?? error.name}`);
    process.exitCode = 1;
  }
}

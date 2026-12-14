import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Fresh test database per run. */
export default function setup() {
  const dbFile = path.resolve(process.cwd(), 'prisma/test.db');
  for (const f of [dbFile, `${dbFile}-journal`]) if (fs.existsSync(f)) fs.unlinkSync(f);
  execSync('npx prisma db push --skip-generate', {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
    stdio: 'pipe',
  });
}

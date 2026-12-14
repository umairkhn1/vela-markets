#!/usr/bin/env node
/**
 * Picks the right Prisma schema for the environment, then generates the client.
 *
 *   DATABASE_URL=postgresql://... -> prisma/schema.postgres.prisma (hosted)
 *   anything else                 -> prisma/schema.prisma          (SQLite, local + tests)
 *
 * Runs as `postinstall`, so Vercel builds the Postgres client without any extra
 * configuration, while a fresh clone still works with no database server.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const url = process.env.DATABASE_URL ?? '';
const usePostgres = url.startsWith('postgres://') || url.startsWith('postgresql://');
const schema = usePostgres ? 'prisma/schema.postgres.prisma' : 'prisma/schema.prisma';

if (!fs.existsSync(schema)) {
  console.error(`prisma schema not found: ${schema}`);
  process.exit(1);
}

console.log(`prisma generate using ${schema}`);
execSync(`npx prisma generate --schema ${schema}`, { stdio: 'inherit' });

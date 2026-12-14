#!/usr/bin/env node
/**
 * The Prisma schema ships with SQLite so a fresh clone runs with no database
 * server. Hosted deployments switch the datasource to Postgres with:
 *
 *   node scripts/set-db-provider.mjs postgresql
 *
 * The models are identical for both providers (JSON is stored as text), so the
 * application code does not change.
 */
import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (!['sqlite', 'postgresql'].includes(target)) {
  console.error('usage: node scripts/set-db-provider.mjs <sqlite|postgresql>');
  process.exit(1);
}

const schemaPath = path.join(process.cwd(), 'apps/api/prisma/schema.prisma');
const schema = fs.readFileSync(schemaPath, 'utf8');
const updated = schema.replace(/provider\s*=\s*"(sqlite|postgresql)"/, `provider = "${target}"`);
fs.writeFileSync(schemaPath, updated);

const exampleUrl = target === 'sqlite' ? 'file:./dev.db' : 'postgresql://user:pass@host:5432/vela?sslmode=require';
console.log(`datasource provider -> ${target}`);
console.log(`set DATABASE_URL="${exampleUrl}" in apps/api/.env, then run: npm --workspace apps/api run db:push`);

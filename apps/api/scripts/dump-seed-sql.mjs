#!/usr/bin/env node
/**
 * Exports the current SQLite database as portable Postgres INSERT statements so a
 * hosted database can be bootstrapped by pasting one file into a SQL editor —
 * no terminal, no local toolchain.
 *
 *   node scripts/dump-seed-sql.mjs > prisma/postgres-seed.sql
 */
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const prisma = new PrismaClient();

// Parents before children so foreign keys hold.
// Only the rows a deployment needs to be usable: accounts you can sign in with,
// their wallets, the tradeable instruments and platform settings. Ticks, trades,
// audit rows and KYC files are generated at runtime and stay out of the seed.
const TABLES = ['User', 'TradingAccount', 'Instrument', 'SystemSetting'];

const q = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
};

const out = [];
out.push('-- Vela Markets: Postgres bootstrap (schema + demo data).');
out.push('-- Paste this whole file into your database SQL editor once.');
out.push('-- Demo credentials: demo@vela.markets / DemoPass123! , admin@vela.markets / AdminPass123!');
out.push('-- Change both passwords before sharing the deployment widely.');
out.push('');
out.push(fs.readFileSync('prisma/schema.postgres.sql', 'utf8'));
out.push('');
out.push('-- Seed data');


for (const table of TABLES) {
  let rows;
  try {
    rows = await prisma.$queryRawUnsafe(`SELECT * FROM "${table}"`);
  } catch (e) {
    console.error(`-- skipped ${table}: ${e.message}`);
    continue;
  }
  if (!rows.length) continue;
  const cols = Object.keys(rows[0]);
  out.push(`\n-- ${table} (${rows.length})`);
  for (const row of rows) {
    out.push(
      `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols
        .map((c) => q(row[c]))
        .join(', ')}) ON CONFLICT DO NOTHING;`,
    );
  }
}


await prisma.$disconnect();
console.log(out.join('\n'));

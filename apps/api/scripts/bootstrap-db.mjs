#!/usr/bin/env node
/**
 * Creates the tables and seeds the demo data on a hosted Postgres the first time
 * the project is built, so a deployment needs no manual SQL step.
 *
 * Runs from `postinstall`, which Vercel executes during the build with the project
 * environment variables available. Local installs point at SQLite and are skipped.
 *
 * Safe to run repeatedly: `db push` is declarative and the seed uses upserts.
 */
import { execSync } from 'node:child_process';

const url = process.env.DATABASE_URL ?? '';
const isPostgres = url.startsWith('postgres://') || url.startsWith('postgresql://');

if (!isPostgres) {
  console.log('bootstrap-db: skipped (DATABASE_URL is not Postgres)');
  process.exit(0);
}
if (process.env.SKIP_DB_BOOTSTRAP === 'true') {
  console.log('bootstrap-db: skipped (SKIP_DB_BOOTSTRAP=true)');
  process.exit(0);
}

try {
  console.log('bootstrap-db: syncing schema');
  execSync('npx prisma db push --skip-generate --schema prisma/schema.postgres.prisma', { stdio: 'inherit' });
  console.log('bootstrap-db: seeding');
  execSync('npx tsx prisma/seed.ts', { stdio: 'inherit' });
  console.log('bootstrap-db: ready');
} catch (error) {
  console.error('\nbootstrap-db: FAILED');
  console.error(String(error?.message ?? error));
  console.error(
    '\nThe database could not be prepared. Check that DATABASE_URL is the Neon pooled\n' +
      'connection string, that the database is awake, and that the URL does not include\n' +
      'unsupported parameters such as channel_binding.\n',
  );
  process.exit(1);
}

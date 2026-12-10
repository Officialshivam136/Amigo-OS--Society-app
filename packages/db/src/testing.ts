/** Test-only helper: creates a throwaway database with the real migrations applied. Never import from app code. */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { config } from 'dotenv';
import { Client } from 'pg';

config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

function withDb(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

export interface TestDatabase {
  name: string;
  ownerUrl: string;
  /** Connection string for the restricted runtime role (what the API uses). */
  appUrl: string;
}

export async function createTestDatabase(name: string): Promise<TestDatabase> {
  const base = process.env.MIGRATION_DATABASE_URL;
  const appBase = process.env.DATABASE_URL;
  if (!base || !appBase) throw new Error('MIGRATION_DATABASE_URL and DATABASE_URL must be set');

  const admin = new Client({ connectionString: withDb(base, 'postgres') });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();

  const ownerUrl = withDb(base, name);
  const cwd = path.resolve(__dirname, '..');
  const env = { ...process.env, MIGRATION_DATABASE_URL: ownerUrl };
  execSync('npx prisma migrate deploy', { cwd, env, stdio: 'pipe' });
  execSync('npx tsx scripts/setup-app-role.ts', { cwd, env, stdio: 'pipe' });
  return { name, ownerUrl, appUrl: withDb(appBase, name) };
}

import { execSync } from 'node:child_process';
import path from 'node:path';
import { Client } from 'pg';
import { TEST_DB, adminUrl, ownerUrl } from './urls';

/** Creates a throwaway database, applies the real migrations, and prepares the restricted app role. */
export default async function setup() {
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();

  const cwd = path.resolve(__dirname, '..');
  const env = { ...process.env, MIGRATION_DATABASE_URL: ownerUrl() };
  execSync('npx prisma migrate deploy', { cwd, env, stdio: 'pipe' });
  execSync('npx tsx scripts/setup-app-role.ts', { cwd, env, stdio: 'pipe' });
}

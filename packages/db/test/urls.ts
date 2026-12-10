import path from 'node:path';
import { config } from 'dotenv';

config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

export const TEST_DB = 'amigo_test';

function withDb(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

export const ownerUrl = () => withDb(process.env.MIGRATION_DATABASE_URL!, TEST_DB);
export const appUrl = () => withDb(process.env.DATABASE_URL!, TEST_DB);
export const adminUrl = () => withDb(process.env.MIGRATION_DATABASE_URL!, 'postgres');

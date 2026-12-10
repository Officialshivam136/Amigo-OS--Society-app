/** Gives the restricted runtime role a login password. Run after migrations (idempotent). */
import path from 'node:path';
import { config } from 'dotenv';
import { Client } from 'pg';

config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main() {
  const url = process.env.MIGRATION_DATABASE_URL;
  const password = process.env.APP_DB_PASSWORD;
  if (!url || !password) throw new Error('MIGRATION_DATABASE_URL and APP_DB_PASSWORD are required');
  const client = new Client({ connectionString: url });
  await client.connect();
  // ALTER ROLE cannot take bind parameters, so quote the literal safely.
  const literal = `'${password.replace(/'/g, "''")}'`;
  await client.query(`ALTER ROLE amigo_app LOGIN PASSWORD ${literal}`);
  await client.end();
  console.log('amigo_app role ready');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

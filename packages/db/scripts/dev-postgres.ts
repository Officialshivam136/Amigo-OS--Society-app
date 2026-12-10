/**
 * Starts a real PostgreSQL for local development when Docker is unavailable.
 * Same engine as production, so row-level security behaves identically.
 * Data lives in packages/db/.pgdata (git-ignored). Stop with Ctrl+C.
 */
import fs from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const dir = path.resolve(__dirname, '../.pgdata');
const port = Number(process.env.PGPORT ?? 5432);

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
  });
  const fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase('amigo');
  console.log(`PostgreSQL ready on localhost:${port} (db: amigo, user: postgres). Ctrl+C to stop.`);

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  setInterval(() => undefined, 1 << 30); // keep the process alive
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

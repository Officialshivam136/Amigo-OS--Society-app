import path from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Load the repo-root .env so every package shares one config file.
config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource: {
    // Migrations must run as the table owner, not the restricted runtime role.
    url: process.env.MIGRATION_DATABASE_URL ?? '',
  },
});

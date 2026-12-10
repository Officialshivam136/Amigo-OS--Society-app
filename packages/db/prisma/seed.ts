import path from 'node:path';
import { config } from 'dotenv';
import { createPrismaClient } from '../src';
import { seedTwoSocieties } from '../src/seed-data';

config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main() {
  const prisma = createPrismaClient(process.env.DATABASE_URL!);
  const data = await seedTwoSocieties(prisma);
  console.log('Seeded demo societies:', data.A.societyId, data.B.societyId);
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

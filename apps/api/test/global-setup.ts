import { createTestDatabase } from '@amigo/db/testing';

/** A throwaway database with the real migrations, so API tests exercise real row-level security. */
export default async function setup() {
  const db = await createTestDatabase('amigo_test_api');
  process.env.DATABASE_URL = db.appUrl;
  process.env.TEST_OWNER_DATABASE_URL = db.ownerUrl;
}

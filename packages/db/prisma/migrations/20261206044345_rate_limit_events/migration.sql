-- CreateTable
CREATE TABLE "rate_limit_events" (
    "id" UUID NOT NULL,
    "bucket" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_limit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rate_limit_events_bucket_key_created_at_idx" ON "rate_limit_events"("bucket", "key", "created_at");

-- CreateIndex
CREATE INDEX "rate_limit_events_created_at_idx" ON "rate_limit_events"("created_at");

-- Rate limiting is trusted server code only.
GRANT SELECT, INSERT, DELETE ON rate_limit_events TO amigo_app;
ALTER TABLE rate_limit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY system_only ON rate_limit_events USING (app.is_system()) WITH CHECK (app.is_system());

-- A user may read the flat and building attached to THEIR OWN membership (any status, e.g. PENDING)
-- without acting inside the society. Needed for the "my societies" list. Read-only.
CREATE POLICY flat_own_membership ON flats FOR SELECT USING (
  EXISTS (SELECT 1 FROM memberships m WHERE m.flat_id = flats.id AND m.user_id = app.user_id())
);
CREATE POLICY building_own_membership ON buildings FOR SELECT USING (
  EXISTS (SELECT 1 FROM flats f JOIN memberships m ON m.flat_id = f.id
          WHERE f.building_id = buildings.id AND m.user_id = app.user_id())
);

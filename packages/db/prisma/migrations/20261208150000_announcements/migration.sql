-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "important" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMPTZ(3),
    "withdrawn_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "announcements_society_id_created_at_idx" ON "announcements"("society_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "announcements_society_id_id_key" ON "announcements"("society_id", "id");

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE announcements ADD CONSTRAINT announcements_title_length CHECK (char_length(title) BETWEEN 3 AND 120);
ALTER TABLE announcements ADD CONSTRAINT announcements_body_length CHECK (char_length(body) BETWEEN 1 AND 4000);

-- ───────────── Privileges and row-level security ─────────────
-- Announcements are never deleted: an office withdraws one instead, so the record remains.
GRANT SELECT, INSERT, UPDATE ON announcements TO amigo_app;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON announcements
  USING (society_id = app.society_id() OR app.is_system())
  WITH CHECK (society_id = app.society_id() OR app.is_system());

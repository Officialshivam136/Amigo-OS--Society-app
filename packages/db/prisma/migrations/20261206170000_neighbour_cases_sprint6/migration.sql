
-- CreateEnum
CREATE TYPE "NeighbourCaseStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_MEDIATION', 'AWAITING_INFO', 'RESOLVED', 'CLOSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "NeighbourCategory" AS ENUM ('NOISE', 'GARBAGE', 'PET', 'WATER_LEAKAGE', 'COMMON_AREA_MISUSE', 'OTHER');

-- CreateEnum
CREATE TYPE "Confidentiality" AS ENUM ('CONFIDENTIAL', 'ANONYMOUS');

-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "neighbour_case_id" UUID;

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "can_handle_confidential" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "societies" ADD COLUMN     "neighbour_seq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "neighbour_cases" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "case_number" TEXT NOT NULL,
    "reporter_membership_id" UUID NOT NULL,
    "category" "NeighbourCategory" NOT NULL,
    "subject_flat_id" UUID,
    "location_note" TEXT,
    "description" TEXT NOT NULL,
    "confidentiality" "Confidentiality" NOT NULL DEFAULT 'CONFIDENTIAL',
    "status" "NeighbourCaseStatus" NOT NULL DEFAULT 'SUBMITTED',
    "assignee_membership_id" UUID,
    "resolution" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "neighbour_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "neighbour_case_comments" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "visibility" "CommentVisibility" NOT NULL DEFAULT 'RESIDENT_VISIBLE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "neighbour_case_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "neighbour_case_history" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "from_status" "NeighbourCaseStatus",
    "to_status" "NeighbourCaseStatus" NOT NULL,
    "changed_by" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "neighbour_case_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "confidential_access_log" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "case_id" UUID,
    "actor_user_id" UUID NOT NULL,
    "actor_kind" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "confidential_access_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "neighbour_cases_society_id_status_idx" ON "neighbour_cases"("society_id", "status");

-- CreateIndex
CREATE INDEX "neighbour_cases_society_id_reporter_membership_id_idx" ON "neighbour_cases"("society_id", "reporter_membership_id");

-- CreateIndex
CREATE INDEX "neighbour_cases_society_id_assignee_membership_id_idx" ON "neighbour_cases"("society_id", "assignee_membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "neighbour_cases_society_id_id_key" ON "neighbour_cases"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "neighbour_cases_society_id_case_number_key" ON "neighbour_cases"("society_id", "case_number");

-- CreateIndex
CREATE INDEX "neighbour_case_comments_society_id_case_id_created_at_idx" ON "neighbour_case_comments"("society_id", "case_id", "created_at");

-- CreateIndex
CREATE INDEX "neighbour_case_history_society_id_case_id_created_at_idx" ON "neighbour_case_history"("society_id", "case_id", "created_at");

-- CreateIndex
CREATE INDEX "confidential_access_log_society_id_case_id_created_at_idx" ON "confidential_access_log"("society_id", "case_id", "created_at");

-- CreateIndex
CREATE INDEX "attachments_society_id_neighbour_case_id_idx" ON "attachments"("society_id", "neighbour_case_id");

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_society_id_neighbour_case_id_fkey" FOREIGN KEY ("society_id", "neighbour_case_id") REFERENCES "neighbour_cases"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_cases" ADD CONSTRAINT "neighbour_cases_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_cases" ADD CONSTRAINT "neighbour_cases_society_id_reporter_membership_id_fkey" FOREIGN KEY ("society_id", "reporter_membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_cases" ADD CONSTRAINT "neighbour_cases_society_id_assignee_membership_id_fkey" FOREIGN KEY ("society_id", "assignee_membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_cases" ADD CONSTRAINT "neighbour_cases_society_id_subject_flat_id_fkey" FOREIGN KEY ("society_id", "subject_flat_id") REFERENCES "flats"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_case_comments" ADD CONSTRAINT "neighbour_case_comments_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_case_comments" ADD CONSTRAINT "neighbour_case_comments_society_id_case_id_fkey" FOREIGN KEY ("society_id", "case_id") REFERENCES "neighbour_cases"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_case_history" ADD CONSTRAINT "neighbour_case_history_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neighbour_case_history" ADD CONSTRAINT "neighbour_case_history_society_id_case_id_fkey" FOREIGN KEY ("society_id", "case_id") REFERENCES "neighbour_cases"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "confidential_access_log" ADD CONSTRAINT "confidential_access_log_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "confidential_access_log" ADD CONSTRAINT "confidential_access_log_society_id_case_id_fkey" FOREIGN KEY ("society_id", "case_id") REFERENCES "neighbour_cases"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Confidential neighbour cases: extra guarantees ─────────────

-- An attachment belongs to at most one parent: a complaint, a parking report, or a confidential case.
ALTER TABLE attachments DROP CONSTRAINT attachments_single_parent;
ALTER TABLE attachments ADD CONSTRAINT attachments_single_parent
  CHECK (num_nonnulls(complaint_id, parking_report_id, neighbour_case_id) <= 1);

-- Only a society admin can be a confidential case handler.
ALTER TABLE memberships ADD CONSTRAINT memberships_handler_is_admin
  CHECK (NOT can_handle_confidential OR role = 'SOCIETY_ADMIN');

-- Existing societies: keep exactly one handler (the earliest admin) so nobody is locked out and nobody gets access by default.
UPDATE memberships m SET can_handle_confidential = true
 WHERE m.role = 'SOCIETY_ADMIN' AND m.status = 'ACTIVE'
   AND m.id = (SELECT m2.id FROM memberships m2
                WHERE m2.society_id = m.society_id AND m2.role = 'SOCIETY_ADMIN' AND m2.status = 'ACTIVE'
                ORDER BY m2.created_at, m2.id LIMIT 1);

-- The reporter must be a resident; the assigned mediator must be an authorised handler.
CREATE FUNCTION check_neighbour_case_people() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.reporter_membership_id IS DISTINCT FROM OLD.reporter_membership_id THEN
    IF NOT EXISTS (SELECT 1 FROM memberships WHERE id = NEW.reporter_membership_id
                     AND society_id = NEW.society_id AND role = 'RESIDENT') THEN
      RAISE EXCEPTION 'a confidential case can only be raised by a resident' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.assignee_membership_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.assignee_membership_id IS DISTINCT FROM OLD.assignee_membership_id) THEN
    IF NOT EXISTS (SELECT 1 FROM memberships WHERE id = NEW.assignee_membership_id
                     AND society_id = NEW.society_id AND role = 'SOCIETY_ADMIN' AND can_handle_confidential) THEN
      RAISE EXCEPTION 'only an authorised case handler can be assigned a confidential case' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER neighbour_cases_people_check BEFORE INSERT OR UPDATE OF reporter_membership_id, assignee_membership_id
  ON neighbour_cases FOR EACH ROW EXECUTE FUNCTION check_neighbour_case_people();

-- ───────────── Privileges and row-level security ─────────────
GRANT SELECT, INSERT, UPDATE ON neighbour_cases TO amigo_app;
-- Comments, history and the access log can be added to but never altered or deleted.
GRANT SELECT, INSERT ON neighbour_case_comments, neighbour_case_history, confidential_access_log TO amigo_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'neighbour_cases', 'neighbour_case_comments', 'neighbour_case_history', 'confidential_access_log'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (society_id = app.society_id() OR app.is_system())
         WITH CHECK (society_id = app.society_id() OR app.is_system())', t);
  END LOOP;
END
$$;

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('CAR', 'TWO_WHEELER', 'BICYCLE', 'OTHER');

-- CreateEnum
CREATE TYPE "ActiveStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ParkingReportStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ParkingCategory" AS ENUM ('WRONG_PARKING', 'BLOCKED_PARKING', 'UNAUTHORIZED_PARKING', 'VISITOR_PARKING', 'OTHER');

-- CreateEnum
CREATE TYPE "ContactPreference" AS ENUM ('IN_APP', 'PHONE_CALL');

-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "parking_report_id" UUID;

-- AlterTable
ALTER TABLE "societies" ADD COLUMN     "parking_seq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "parking_slots" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "building_id" UUID NOT NULL,
    "slot_number" TEXT NOT NULL,
    "assigned_flat_id" UUID,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parking_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "owner_membership_id" UUID NOT NULL,
    "flat_id" UUID,
    "registration_number" TEXT NOT NULL,
    "vehicle_type" "VehicleType" NOT NULL,
    "make_model" TEXT,
    "colour" TEXT,
    "assigned_slot_id" UUID,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_reports" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "report_number" TEXT NOT NULL,
    "reporter_membership_id" UUID NOT NULL,
    "category" "ParkingCategory" NOT NULL,
    "location" TEXT NOT NULL,
    "vehicle_id" UUID,
    "vehicle_registration" TEXT,
    "description" TEXT NOT NULL,
    "contact_preference" "ContactPreference" NOT NULL DEFAULT 'IN_APP',
    "status" "ParkingReportStatus" NOT NULL DEFAULT 'SUBMITTED',
    "assignee_membership_id" UUID,
    "findings" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "parking_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_report_comments" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "visibility" "CommentVisibility" NOT NULL DEFAULT 'RESIDENT_VISIBLE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parking_report_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_report_history" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "from_status" "ParkingReportStatus",
    "to_status" "ParkingReportStatus" NOT NULL,
    "changed_by" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parking_report_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "parking_slots_society_id_assigned_flat_id_idx" ON "parking_slots"("society_id", "assigned_flat_id");

-- CreateIndex
CREATE UNIQUE INDEX "parking_slots_society_id_id_key" ON "parking_slots"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "parking_slots_society_id_building_id_slot_number_key" ON "parking_slots"("society_id", "building_id", "slot_number");

-- CreateIndex
CREATE INDEX "vehicles_society_id_owner_membership_id_idx" ON "vehicles"("society_id", "owner_membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_society_id_id_key" ON "vehicles"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_society_id_registration_number_key" ON "vehicles"("society_id", "registration_number");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_society_id_assigned_slot_id_key" ON "vehicles"("society_id", "assigned_slot_id");

-- CreateIndex
CREATE INDEX "parking_reports_society_id_status_idx" ON "parking_reports"("society_id", "status");

-- CreateIndex
CREATE INDEX "parking_reports_society_id_reporter_membership_id_idx" ON "parking_reports"("society_id", "reporter_membership_id");

-- CreateIndex
CREATE INDEX "parking_reports_society_id_assignee_membership_id_idx" ON "parking_reports"("society_id", "assignee_membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "parking_reports_society_id_id_key" ON "parking_reports"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "parking_reports_society_id_report_number_key" ON "parking_reports"("society_id", "report_number");

-- CreateIndex
CREATE INDEX "parking_report_comments_society_id_report_id_created_at_idx" ON "parking_report_comments"("society_id", "report_id", "created_at");

-- CreateIndex
CREATE INDEX "parking_report_history_society_id_report_id_created_at_idx" ON "parking_report_history"("society_id", "report_id", "created_at");

-- CreateIndex
CREATE INDEX "attachments_society_id_parking_report_id_idx" ON "attachments"("society_id", "parking_report_id");

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_society_id_parking_report_id_fkey" FOREIGN KEY ("society_id", "parking_report_id") REFERENCES "parking_reports"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_slots" ADD CONSTRAINT "parking_slots_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_slots" ADD CONSTRAINT "parking_slots_society_id_building_id_fkey" FOREIGN KEY ("society_id", "building_id") REFERENCES "buildings"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_slots" ADD CONSTRAINT "parking_slots_society_id_assigned_flat_id_fkey" FOREIGN KEY ("society_id", "assigned_flat_id") REFERENCES "flats"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_society_id_owner_membership_id_fkey" FOREIGN KEY ("society_id", "owner_membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_society_id_flat_id_fkey" FOREIGN KEY ("society_id", "flat_id") REFERENCES "flats"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_society_id_assigned_slot_id_fkey" FOREIGN KEY ("society_id", "assigned_slot_id") REFERENCES "parking_slots"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reports" ADD CONSTRAINT "parking_reports_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reports" ADD CONSTRAINT "parking_reports_society_id_reporter_membership_id_fkey" FOREIGN KEY ("society_id", "reporter_membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reports" ADD CONSTRAINT "parking_reports_society_id_assignee_membership_id_fkey" FOREIGN KEY ("society_id", "assignee_membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reports" ADD CONSTRAINT "parking_reports_society_id_vehicle_id_fkey" FOREIGN KEY ("society_id", "vehicle_id") REFERENCES "vehicles"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_report_comments" ADD CONSTRAINT "parking_report_comments_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_report_comments" ADD CONSTRAINT "parking_report_comments_society_id_report_id_fkey" FOREIGN KEY ("society_id", "report_id") REFERENCES "parking_reports"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_report_history" ADD CONSTRAINT "parking_report_history_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_report_history" ADD CONSTRAINT "parking_report_history_society_id_report_id_fkey" FOREIGN KEY ("society_id", "report_id") REFERENCES "parking_reports"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Parking: integrity rules the database enforces itself ─────────────

-- An attachment belongs to at most one parent.
ALTER TABLE attachments ADD CONSTRAINT attachments_single_parent
  CHECK (complaint_id IS NULL OR parking_report_id IS NULL);

-- A vehicle may only occupy a slot that is allocated to ITS flat.
CREATE FUNCTION check_vehicle_slot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE slot_flat uuid;
BEGIN
  IF NEW.assigned_slot_id IS NOT NULL THEN
    SELECT assigned_flat_id INTO slot_flat FROM parking_slots
      WHERE id = NEW.assigned_slot_id AND society_id = NEW.society_id;
    IF slot_flat IS NULL OR NEW.flat_id IS NULL OR slot_flat <> NEW.flat_id THEN
      RAISE EXCEPTION 'vehicle may only use a slot allocated to its own flat' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER vehicles_slot_check BEFORE INSERT OR UPDATE OF assigned_slot_id, flat_id ON vehicles
  FOR EACH ROW EXECUTE FUNCTION check_vehicle_slot();

-- Re-allocating or deactivating a slot must not strand a vehicle in it.
CREATE FUNCTION check_slot_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.assigned_flat_id IS DISTINCT FROM OLD.assigned_flat_id OR NEW.status <> OLD.status)
     AND EXISTS (SELECT 1 FROM vehicles v WHERE v.assigned_slot_id = NEW.id AND v.society_id = NEW.society_id) THEN
    RAISE EXCEPTION 'slot still has a vehicle assigned' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER slots_change_check BEFORE UPDATE OF assigned_flat_id, status ON parking_slots
  FOR EACH ROW EXECUTE FUNCTION check_slot_change();

-- ───────────── Parking: privileges and row-level security ─────────────
GRANT SELECT, INSERT, UPDATE ON vehicles, parking_slots, parking_reports TO amigo_app;
-- Append-only trails and comments: the app can add rows but never alter or delete them.
GRANT SELECT, INSERT ON parking_report_comments, parking_report_history TO amigo_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'vehicles', 'parking_slots', 'parking_reports', 'parking_report_comments', 'parking_report_history'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (society_id = app.society_id() OR app.is_system())
         WITH CHECK (society_id = app.society_id() OR app.is_system())', t);
  END LOOP;
END
$$;

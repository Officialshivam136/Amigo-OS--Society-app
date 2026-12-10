
-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('REQUESTED', 'ASSIGNED', 'ACCEPTED', 'AWAITING_APPROVAL', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "booking_id" UUID;

-- AlterTable
ALTER TABLE "societies" ADD COLUMN     "service_seq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "service_categories" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_providers" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "business_name" TEXT NOT NULL,
    "contact_name" TEXT NOT NULL,
    "coverage_note" TEXT,
    "verification_status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verification_note" TEXT,
    "verified_at" TIMESTAMPTZ(3),
    "verified_by" UUID,
    "active_status" "ActiveStatus" NOT NULL DEFAULT 'INACTIVE',
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "availability_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "service_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_categories" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,

    CONSTRAINT "provider_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_bookings" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "booking_number" TEXT NOT NULL,
    "resident_membership_id" UUID NOT NULL,
    "flat_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "provider_id" UUID,
    "description" TEXT NOT NULL,
    "preferred_date" DATE,
    "preferred_window" TEXT,
    "access_instructions" TEXT,
    "status" "BookingStatus" NOT NULL DEFAULT 'REQUESTED',
    "quotation_seq" INTEGER NOT NULL DEFAULT 0,
    "approved_quotation_id" UUID,
    "completion_notes" TEXT,
    "completed_at" TIMESTAMPTZ(3),
    "closed_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "feedback_rating" INTEGER,
    "feedback_comment" TEXT,
    "feedback_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "service_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "labour_paise" BIGINT NOT NULL,
    "material_paise" BIGINT NOT NULL,
    "tax_paise" BIGINT NOT NULL,
    "total_paise" BIGINT NOT NULL,
    "notes" TEXT,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "status" "QuotationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_history" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "from_status" "BookingStatus",
    "to_status" "BookingStatus" NOT NULL,
    "changed_by" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_messages" (
    "id" UUID NOT NULL,
    "society_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_society_id_id_key" ON "service_categories"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_society_id_name_key" ON "service_categories"("society_id", "name");

-- CreateIndex
CREATE INDEX "service_providers_society_id_active_status_idx" ON "service_providers"("society_id", "active_status");

-- CreateIndex
CREATE UNIQUE INDEX "service_providers_society_id_id_key" ON "service_providers"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_providers_society_id_membership_id_key" ON "service_providers"("society_id", "membership_id");

-- CreateIndex
CREATE INDEX "provider_categories_society_id_category_id_idx" ON "provider_categories"("society_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "provider_categories_provider_id_category_id_key" ON "provider_categories"("provider_id", "category_id");

-- CreateIndex
CREATE INDEX "service_bookings_society_id_status_idx" ON "service_bookings"("society_id", "status");

-- CreateIndex
CREATE INDEX "service_bookings_society_id_resident_membership_id_idx" ON "service_bookings"("society_id", "resident_membership_id");

-- CreateIndex
CREATE INDEX "service_bookings_society_id_provider_id_idx" ON "service_bookings"("society_id", "provider_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_bookings_society_id_id_key" ON "service_bookings"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_bookings_society_id_booking_number_key" ON "service_bookings"("society_id", "booking_number");

-- CreateIndex
CREATE INDEX "quotations_society_id_booking_id_idx" ON "quotations"("society_id", "booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_society_id_id_key" ON "quotations"("society_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_booking_id_version_key" ON "quotations"("booking_id", "version");

-- CreateIndex
CREATE INDEX "booking_history_society_id_booking_id_created_at_idx" ON "booking_history"("society_id", "booking_id", "created_at");

-- CreateIndex
CREATE INDEX "booking_messages_society_id_booking_id_created_at_idx" ON "booking_messages"("society_id", "booking_id", "created_at");

-- CreateIndex
CREATE INDEX "attachments_society_id_booking_id_idx" ON "attachments"("society_id", "booking_id");

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_society_id_booking_id_fkey" FOREIGN KEY ("society_id", "booking_id") REFERENCES "service_bookings"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_categories" ADD CONSTRAINT "service_categories_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_providers" ADD CONSTRAINT "service_providers_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_providers" ADD CONSTRAINT "service_providers_society_id_membership_id_fkey" FOREIGN KEY ("society_id", "membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_categories" ADD CONSTRAINT "provider_categories_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_categories" ADD CONSTRAINT "provider_categories_society_id_provider_id_fkey" FOREIGN KEY ("society_id", "provider_id") REFERENCES "service_providers"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_categories" ADD CONSTRAINT "provider_categories_society_id_category_id_fkey" FOREIGN KEY ("society_id", "category_id") REFERENCES "service_categories"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_society_id_resident_membership_id_fkey" FOREIGN KEY ("society_id", "resident_membership_id") REFERENCES "memberships"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_society_id_flat_id_fkey" FOREIGN KEY ("society_id", "flat_id") REFERENCES "flats"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_society_id_category_id_fkey" FOREIGN KEY ("society_id", "category_id") REFERENCES "service_categories"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_society_id_provider_id_fkey" FOREIGN KEY ("society_id", "provider_id") REFERENCES "service_providers"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_society_id_approved_quotation_id_fkey" FOREIGN KEY ("society_id", "approved_quotation_id") REFERENCES "quotations"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_society_id_booking_id_fkey" FOREIGN KEY ("society_id", "booking_id") REFERENCES "service_bookings"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_society_id_provider_id_fkey" FOREIGN KEY ("society_id", "provider_id") REFERENCES "service_providers"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_history" ADD CONSTRAINT "booking_history_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_history" ADD CONSTRAINT "booking_history_society_id_booking_id_fkey" FOREIGN KEY ("society_id", "booking_id") REFERENCES "service_bookings"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_messages" ADD CONSTRAINT "booking_messages_society_id_fkey" FOREIGN KEY ("society_id") REFERENCES "societies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_messages" ADD CONSTRAINT "booking_messages_society_id_booking_id_fkey" FOREIGN KEY ("society_id", "booking_id") REFERENCES "service_bookings"("society_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Home services: guarantees the database keeps even if the API is wrong ─────────────

-- An attachment belongs to at most one parent.
ALTER TABLE attachments DROP CONSTRAINT attachments_single_parent;
ALTER TABLE attachments ADD CONSTRAINT attachments_single_parent
  CHECK (num_nonnulls(complaint_id, parking_report_id, neighbour_case_id, booking_id) <= 1);

-- Money is whole paise, never negative, and the total is exactly the sum of its parts.
ALTER TABLE quotations ADD CONSTRAINT quotations_amounts_ok
  CHECK (labour_paise >= 0 AND material_paise >= 0 AND tax_paise >= 0
         AND total_paise = labour_paise + material_paise + tax_paise AND total_paise > 0);
ALTER TABLE service_bookings ADD CONSTRAINT bookings_rating_range
  CHECK (feedback_rating IS NULL OR feedback_rating BETWEEN 1 AND 5);

-- A provider record must hang off a PROVIDER membership.
CREATE FUNCTION check_provider_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM memberships WHERE id = NEW.membership_id
                   AND society_id = NEW.society_id AND role = 'PROVIDER') THEN
    RAISE EXCEPTION 'a service provider must be a PROVIDER member of the society' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER service_providers_membership_check BEFORE INSERT OR UPDATE OF membership_id
  ON service_providers FOR EACH ROW EXECUTE FUNCTION check_provider_membership();

-- A booking belongs to a resident, and to that resident's own flat.
-- A provider can only be given a job if they are verified, active, and cover the job's category.
CREATE FUNCTION check_booking_people() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM memberships WHERE id = NEW.resident_membership_id
                     AND society_id = NEW.society_id AND role = 'RESIDENT' AND flat_id = NEW.flat_id) THEN
      RAISE EXCEPTION 'a booking must be raised by a resident for their own flat' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.provider_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.provider_id IS DISTINCT FROM OLD.provider_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM service_providers p
       WHERE p.id = NEW.provider_id AND p.society_id = NEW.society_id
         AND p.active_status = 'ACTIVE' AND p.verification_status = 'VERIFIED'
         AND EXISTS (SELECT 1 FROM provider_categories pc
                      WHERE pc.provider_id = p.id AND pc.category_id = NEW.category_id)
    ) THEN
      RAISE EXCEPTION 'provider is not approved for this job' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER service_bookings_people_check BEFORE INSERT OR UPDATE OF provider_id, resident_membership_id, flat_id
  ON service_bookings FOR EACH ROW EXECUTE FUNCTION check_booking_people();

-- Quotations: the figures never change. An approved quotation cannot change at all.
-- A pending one can only be decided (approved, rejected, superseded), once.
CREATE FUNCTION guard_quotation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'APPROVED' THEN
    RAISE EXCEPTION 'an approved quotation cannot be changed' USING ERRCODE = '23514';
  END IF;
  IF NEW.labour_paise <> OLD.labour_paise OR NEW.material_paise <> OLD.material_paise
     OR NEW.tax_paise <> OLD.tax_paise OR NEW.total_paise <> OLD.total_paise
     OR NEW.notes IS DISTINCT FROM OLD.notes OR NEW.valid_until <> OLD.valid_until
     OR NEW.booking_id <> OLD.booking_id OR NEW.provider_id <> OLD.provider_id
     OR NEW.version <> OLD.version THEN
    RAISE EXCEPTION 'quotation figures cannot be changed: submit a new quotation' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'SUBMITTED' AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a decided quotation cannot be decided again' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER quotations_guard BEFORE UPDATE ON quotations
  FOR EACH ROW EXECUTE FUNCTION guard_quotation();

-- Every society starts with the standard service categories (new societies get them when created).
INSERT INTO service_categories (id, society_id, name, sort_order)
SELECT gen_random_uuid(), s.id, c.name, c.ord
  FROM societies s
 CROSS JOIN (VALUES ('Plumbing', 0), ('Electrical', 1), ('Carpentry', 2), ('AC servicing', 3),
                    ('Cleaning', 4), ('Appliance repair', 5), ('Pest control', 6)) AS c(name, ord);

-- ───────────── Privileges and row-level security ─────────────
GRANT SELECT, INSERT, UPDATE ON service_categories, service_providers, service_bookings TO amigo_app;
GRANT SELECT, INSERT, DELETE ON provider_categories TO amigo_app;
-- Quotation figures are never updated: only the decision columns can be written.
GRANT SELECT, INSERT ON quotations TO amigo_app;
GRANT UPDATE (status, decided_at) ON quotations TO amigo_app;
GRANT SELECT, INSERT ON booking_history, booking_messages TO amigo_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'service_categories', 'service_providers', 'provider_categories', 'service_bookings',
    'quotations', 'booking_history', 'booking_messages'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (society_id = app.society_id() OR app.is_system())
         WITH CHECK (society_id = app.society_id() OR app.is_system())', t);
  END LOOP;
END
$$;

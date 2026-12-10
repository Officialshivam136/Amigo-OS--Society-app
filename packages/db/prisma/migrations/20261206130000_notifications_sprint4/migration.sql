-- AlterTable
ALTER TABLE "societies" ADD COLUMN     "auto_close_days" INTEGER;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "push_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "push_error" TEXT,
ADD COLUMN     "push_next_at" TIMESTAMPTZ(3),
ADD COLUMN     "push_status" TEXT NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","category")
);

-- CreateIndex
CREATE INDEX "notifications_push_status_push_next_at_idx" ON "notifications"("push_status", "push_next_at");

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE societies ADD CONSTRAINT societies_auto_close_days_range
  CHECK (auto_close_days IS NULL OR auto_close_days BETWEEN 1 AND 90);
ALTER TABLE notifications ADD CONSTRAINT notifications_push_status_valid
  CHECK (push_status IN ('PENDING', 'SENT', 'SKIPPED', 'FAILED'));

-- Per-user table: the app role only ever sees the signed-in user's own preferences.
GRANT SELECT, INSERT, UPDATE, DELETE ON notification_preferences TO amigo_app;
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_notification_preferences ON notification_preferences
  USING (user_id = app.user_id() OR app.is_system())
  WITH CHECK (user_id = app.user_id() OR app.is_system());

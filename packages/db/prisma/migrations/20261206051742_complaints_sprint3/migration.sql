-- AlterTable
ALTER TABLE "complaints" ADD COLUMN     "feedback_at" TIMESTAMPTZ(3),
ADD COLUMN     "feedback_comment" TEXT,
ADD COLUMN     "feedback_rating" INTEGER;

-- AlterTable
ALTER TABLE "societies" ADD COLUMN     "sla_policy" JSONB;

ALTER TABLE complaints ADD CONSTRAINT complaints_feedback_rating_range
  CHECK (feedback_rating IS NULL OR feedback_rating BETWEEN 1 AND 5);
-- Feedback is only valid on closed complaints.
ALTER TABLE complaints ADD CONSTRAINT complaints_feedback_only_when_closed
  CHECK (feedback_rating IS NULL OR status = 'CLOSED');

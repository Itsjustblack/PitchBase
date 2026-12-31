-- CreateEnum
CREATE TYPE "send_fail_reason" AS ENUM ('refused', 'rate_limited', 'quota', 'key', 'no_answer', 'bounced', 'suppressed');

-- AlterEnum
BEGIN;
CREATE TYPE "proposal_stage_new" AS ENUM ('draft', 'in_review', 'approved', 'sending', 'delivered', 'failed');
ALTER TABLE "public"."proposals" ALTER COLUMN "stage" DROP DEFAULT;
-- sent and delivered both become delivered; send_failed, send_unconfirmed and bounced all become failed.
ALTER TABLE "proposals" ALTER COLUMN "stage" TYPE "proposal_stage_new" USING (
  CASE "stage"::text
    WHEN 'sent' THEN 'delivered'
    WHEN 'delivered' THEN 'delivered'
    WHEN 'send_failed' THEN 'failed'
    WHEN 'send_unconfirmed' THEN 'failed'
    WHEN 'bounced' THEN 'failed'
    ELSE "stage"::text
  END
)::"proposal_stage_new";
ALTER TYPE "proposal_stage" RENAME TO "proposal_stage_old";
ALTER TYPE "proposal_stage_new" RENAME TO "proposal_stage";
DROP TYPE "public"."proposal_stage_old";
ALTER TABLE "proposals" ALTER COLUMN "stage" SET DEFAULT 'draft';
COMMIT;

-- AlterTable
ALTER TABLE "emails" ADD COLUMN     "fail_reason" "send_fail_reason";

-- Files the old worker had not finished are cleared by the clean-up timer.
UPDATE "material" SET "status" = 'removing' WHERE "status" IN ('reading', 'failed');

-- AlterEnum
BEGIN;
CREATE TYPE "material_status_new" AS ENUM ('uploading', 'ready', 'removing');
ALTER TABLE "material" ALTER COLUMN "status" TYPE "material_status_new" USING ("status"::text::"material_status_new");
ALTER TYPE "material_status" RENAME TO "material_status_old";
ALTER TYPE "material_status_new" RENAME TO "material_status";
DROP TYPE "public"."material_status_old";
COMMIT;

-- AlterTable
ALTER TABLE "ai_calls" ADD COLUMN     "form_key" UUID,
ADD COLUMN     "owner_id" UUID,
ALTER COLUMN "proposal_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "material" DROP COLUMN "attempts",
DROP COLUMN "problem",
ADD COLUMN     "form_key" UUID,
ALTER COLUMN "proposal_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "intake_forms" (
    "owner_id" UUID NOT NULL,
    "form_key" UUID NOT NULL,
    "touched_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reading_at" TIMESTAMPTZ,
    "notes_key" TEXT NOT NULL DEFAULT '',
    "found" JSONB,

    CONSTRAINT "intake_forms_pkey" PRIMARY KEY ("owner_id","form_key")
);

-- CreateIndex
CREATE INDEX "intake_forms_touched_at_idx" ON "intake_forms"("touched_at");

-- CreateIndex
CREATE INDEX "ai_calls_owner_id_form_key_idx" ON "ai_calls"("owner_id", "form_key");

-- CreateIndex
CREATE UNIQUE INDEX "material_added_by_id_form_key_request_key_key" ON "material"("added_by_id", "form_key", "request_key");


-- Row security for the new table.
ALTER TABLE "intake_forms" ENABLE ROW LEVEL SECURITY;

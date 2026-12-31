-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "link_code" TEXT,
ADD COLUMN     "link_off_at" TIMESTAMPTZ;

-- CreateIndex
CREATE UNIQUE INDEX "proposals_link_code_key" ON "proposals"("link_code");


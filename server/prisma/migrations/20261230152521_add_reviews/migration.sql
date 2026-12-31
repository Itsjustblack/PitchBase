-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "approved_at" TIMESTAMPTZ,
ADD COLUMN     "review_turn_id" UUID,
ADD COLUMN     "submitted_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "reviewers" (
    "proposal_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "approved_version" INTEGER,

    CONSTRAINT "reviewers_pkey" PRIMARY KEY ("proposal_id","user_id")
);

-- CreateIndex
CREATE INDEX "reviewers_user_id_idx" ON "reviewers"("user_id");

-- AddForeignKey
ALTER TABLE "reviewers" ADD CONSTRAINT "reviewers_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviewers" ADD CONSTRAINT "reviewers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reviewers" ENABLE ROW LEVEL SECURITY;

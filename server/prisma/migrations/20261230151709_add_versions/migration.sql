-- AlterTable
ALTER TABLE "drafts" ADD COLUMN     "check_approach" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "proposal_versions" (
    "proposal_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id" UUID NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "changes" JSONB NOT NULL,

    CONSTRAINT "proposal_versions_pkey" PRIMARY KEY ("proposal_id","number")
);

-- CreateIndex
CREATE INDEX "activity_log_at_idx" ON "activity_log"("at");

-- AddForeignKey
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row security for the new table.
ALTER TABLE "proposal_versions" ENABLE ROW LEVEL SECURITY;

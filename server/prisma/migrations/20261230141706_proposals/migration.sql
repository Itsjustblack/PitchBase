-- CreateEnum
CREATE TYPE "proposal_stage" AS ENUM ('draft', 'in_review', 'approved', 'sending', 'send_failed', 'send_unconfirmed', 'sent', 'delivered', 'bounced');

-- CreateTable
CREATE TABLE "proposals" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "request_key" UUID NOT NULL,
    "stage" "proposal_stage" NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "client_name" TEXT NOT NULL,
    "client_email" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "job_title" TEXT NOT NULL DEFAULT '',
    "industry" TEXT NOT NULL DEFAULT '',
    "budget_usd" TEXT NOT NULL DEFAULT '',
    "call_date" DATE NOT NULL,
    "needs" TEXT NOT NULL,
    "goals" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "services" TEXT NOT NULL,
    "timeline" TEXT NOT NULL,
    "price" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_log" (
    "id" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "proposal_id" UUID,
    "detail" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "activity_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "proposals_owner_id_request_key_key" ON "proposals"("owner_id", "request_key");

-- CreateIndex
CREATE INDEX "activity_log_proposal_id_idx" ON "activity_log"("proposal_id");

-- CreateIndex
CREATE INDEX "activity_log_actor_id_idx" ON "activity_log"("actor_id");

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row security for the new tables.
ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "activity_log" ENABLE ROW LEVEL SECURITY;

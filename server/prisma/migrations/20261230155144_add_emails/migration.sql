-- CreateEnum
CREATE TYPE "email_status" AS ENUM ('waiting', 'sent', 'failed', 'unconfirmed');

-- CreateTable
CREATE TABLE "emails" (
    "id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "status" "email_status" NOT NULL DEFAULT 'waiting',
    "sent_by_id" UUID NOT NULL,
    "to" TEXT NOT NULL,
    "reply_to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "salesperson" TEXT NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "refused" INTEGER NOT NULL DEFAULT 0,
    "first_try_at" TIMESTAMPTZ,
    "locked_until" TIMESTAMPTZ,
    "error" TEXT NOT NULL DEFAULT '',
    "provider_id" TEXT,
    "alerted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "emails_proposal_id_idx" ON "emails"("proposal_id");

-- CreateIndex
CREATE INDEX "emails_status_idx" ON "emails"("status");

-- AddForeignKey
ALTER TABLE "emails" ADD CONSTRAINT "emails_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "emails" ENABLE ROW LEVEL SECURITY;

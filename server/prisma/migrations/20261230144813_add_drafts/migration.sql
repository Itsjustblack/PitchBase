-- CreateEnum
CREATE TYPE "draft_status" AS ENUM ('drafting', 'ready', 'failed');

-- CreateTable
CREATE TABLE "drafts" (
    "proposal_id" UUID NOT NULL,
    "status" "draft_status" NOT NULL DEFAULT 'drafting',
    "run_key" UUID NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL,
    "section" TEXT,
    "error" TEXT NOT NULL DEFAULT '',
    "content" JSONB,
    "suggestion" JSONB,
    "questions" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "drafts_pkey" PRIMARY KEY ("proposal_id")
);

-- CreateTable
CREATE TABLE "ai_calls" (
    "id" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "proposal_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cost_usd" DOUBLE PRECISION,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_calls_proposal_id_idx" ON "ai_calls"("proposal_id");

-- CreateIndex
CREATE INDEX "ai_calls_at_idx" ON "ai_calls"("at");

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row security for the new tables.
ALTER TABLE "drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_calls" ENABLE ROW LEVEL SECURITY;

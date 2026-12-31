-- CreateEnum
CREATE TYPE "material_kind" AS ENUM ('CLIENT_INFO', 'PAST_EXAMPLE');

-- CreateEnum
CREATE TYPE "material_status" AS ENUM ('uploading', 'reading', 'ready', 'failed', 'removing');

-- CreateTable
CREATE TABLE "material" (
    "id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "request_key" UUID NOT NULL,
    "added_by_id" UUID NOT NULL,
    "kind" "material_kind" NOT NULL,
    "status" "material_status" NOT NULL,
    "name" TEXT NOT NULL,
    "file_type" TEXT,
    "text" TEXT NOT NULL DEFAULT '',
    "chars" INTEGER NOT NULL DEFAULT 0,
    "problem" TEXT NOT NULL DEFAULT '',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "material_status_idx" ON "material"("status");

-- CreateIndex
CREATE UNIQUE INDEX "material_proposal_id_request_key_key" ON "material"("proposal_id", "request_key");

-- AddForeignKey
ALTER TABLE "material" ADD CONSTRAINT "material_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "proposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row security for the new table.
ALTER TABLE "material" ENABLE ROW LEVEL SECURITY;

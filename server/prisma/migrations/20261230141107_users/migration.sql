-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('admin', 'salesperson', 'viewer');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('invited', 'joined', 'revoked');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "role" "user_role" NOT NULL,
    "status" "user_status" NOT NULL DEFAULT 'invited',
    "joined_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");


-- Row security: every table, Prisma's own too. IF EXISTS because the shadow database has no _prisma_migrations.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

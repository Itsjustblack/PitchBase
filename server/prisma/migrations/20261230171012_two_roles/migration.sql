-- AlterEnum
BEGIN;
-- A viewer could only read, so they lose access; an admin can invite them again.
UPDATE "users" SET "role" = 'salesperson', "status" = 'revoked' WHERE "role" = 'viewer';
CREATE TYPE "user_role_new" AS ENUM ('admin', 'salesperson');
ALTER TABLE "users" ALTER COLUMN "role" TYPE "user_role_new" USING ("role"::text::"user_role_new");
ALTER TYPE "user_role" RENAME TO "user_role_old";
ALTER TYPE "user_role_new" RENAME TO "user_role";
DROP TYPE "public"."user_role_old";
COMMIT;


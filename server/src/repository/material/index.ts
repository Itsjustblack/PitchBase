import type { Prisma } from "@/generated/prisma/client";

/** An item being removed is already gone for the user. */
export const listMaterial = (db: Prisma.TransactionClient, where: Prisma.MaterialWhereInput) =>
  db.material.findMany({ where: { AND: [where, { status: { not: "removing" } }] }, orderBy: { createdAt: "asc" } });

export const findMaterial = (db: Prisma.TransactionClient, where: Prisma.MaterialWhereInput, id: string) =>
  db.material.findFirst({ where: { AND: [where, { id, status: { not: "removing" } }] } });

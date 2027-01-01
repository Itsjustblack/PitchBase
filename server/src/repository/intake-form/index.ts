import type { Prisma } from "@/generated/prisma/client";

/** Holds the form's row until the transaction ends, so changes to one form take turns, and marks it used. */
export async function holdForm(tx: Prisma.TransactionClient, ownerId: string, formKey: string) {
  const touchedAt = new Date();
  // One statement, not two: every trip to the database keeps the next request waiting.
  await tx.intakeForm.upsert({ where: { ownerId_formKey: { ownerId, formKey } }, create: { ownerId, formKey, touchedAt }, update: { touchedAt }, select: { formKey: true } });
}

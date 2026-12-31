import type { Prisma } from "@/generated/prisma/client";

/** Holds the form's row until the transaction ends, so changes to one form take turns, and marks it used. */
export async function holdForm(tx: Prisma.TransactionClient, ownerId: string, formKey: string) {
  await tx.intakeForm.createMany({ data: { ownerId, formKey }, skipDuplicates: true });
  await tx.intakeForm.updateMany({ where: { ownerId, formKey }, data: { touchedAt: new Date() } });
}

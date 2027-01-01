import type { ProposalForm } from "./proposal";

/** The form fields Claude may fill from the notes, by step. The salesperson's name comes from their account. */
export const CLIENT_FIELDS = ["clientName", "clientEmail", "company", "jobTitle", "industry", "callDate"] as const;
export const PROJECT_FIELDS = ["title", "needs", "goals", "scope", "services", "timeline", "price", "budgetUsd"] as const;
export const NOTE_FIELDS = [...CLIENT_FIELDS, ...PROJECT_FIELDS] as const;

export type NoteValues = Record<keyof ProposalForm, string>;
export type Found = Partial<NoteValues>;
/** Reply of POST /api/forms/:formKey/read. notesKey changes when the client notes do; "" means there are none. */
export type ReadNotes = { notesKey: string; found: Found };

/** Puts what the notes say into blank fields, or over an earlier note's value; typed values stay. */
export function mergeFound(values: NoteValues, filled: Found, found: Found) {
  const next: NoteValues = { ...values };
  const fromNotes: Found = {};
  for (const field of NOTE_FIELDS) {
    if (values[field].trim() && values[field] !== filled[field]) continue;
    next[field] = found[field] ?? "";
    if (found[field]) fromNotes[field] = found[field];
  }
  return { values: next, filled: fromNotes };
}

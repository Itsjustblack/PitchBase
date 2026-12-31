import type { ComponentProps, ElementType } from "react";
import { Field as FieldRoot, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Props = ComponentProps<"input"> & {
  label: string;
  name: string;
  error?: string;
  note?: string;
  multiline?: boolean;
  /** Swaps the plain input for one that formats what is typed, such as an amount. */
  input?: ElementType;
};

/** A labelled input with its note and error under it. Spread React Hook Form's register() into it. */
export function Field({ label, error, note, multiline, input, ...props }: Props) {
  const errorId = `${props.name}-error`;
  const noteId = `${props.name}-note`;
  const shared = {
    id: props.name,
    "aria-invalid": !!error,
    "aria-describedby": [note && noteId, error && errorId].filter(Boolean).join(" ") || undefined,
    ...props,
  };
  const Control = input ?? Input;
  return (
    <FieldRoot className="gap-1.5" data-invalid={!!error}>
      <FieldLabel htmlFor={props.name}>{label}</FieldLabel>
      {multiline ? <Textarea rows={4} {...(shared as ComponentProps<"textarea">)} /> : <Control {...shared} />}
      {note && <FieldDescription id={noteId}>{note}</FieldDescription>}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </FieldRoot>
  );
}

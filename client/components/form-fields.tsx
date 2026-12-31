"use client";

import { FORM_FIELDS } from "@/lib/contracts/edit";
import { proposalSchema, today, type ProposalForm } from "@/lib/contracts/proposal";
import { Controller, type Control, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { DateField } from "@/components/date-field";
import { Field } from "@/components/field";
import { MoneyInput } from "@/components/money-input";
import { FieldGroup } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import type { z } from "zod";

// What the form holds, which is what the schema takes in: fields with a default are optional here.
type Values = z.input<typeof proposalSchema>;
type Name = keyof ProposalForm;
/** Amounts, which are formatted as they are typed. */
const MONEY: Name[] = ["price", "budgetUsd"];

type Props = {
  names: readonly Name[];
  register: UseFormRegister<Values>;
  control: Control<Values>;
  errors: FieldErrors<Values>;
  /** An optional line under a field, such as where its value came from. */
  note?: (name: Name) => string | undefined;
};

/** The intake fields, laid out the same way on the new form and when the details are edited. */
export function FormFields({ names, register, control, errors, note }: Props) {
  return (
    // Short fields sit two to a row; the long ones take the width.
    <FieldGroup className="grid gap-5 sm:grid-cols-2">
      {names.map((name) => {
        const label = FORM_FIELDS[name];
        const error = errors[name]?.message;
        return (
          <div key={name} className={cn(label.multiline && "sm:col-span-2")}>
            {name === "callDate" ? (
              <Controller
                control={control}
                name="callDate"
                render={({ field }) => (
                  <DateField label={label.label} name={name} value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} max={today()} error={error} note={note?.(name)} />
                )}
              />
            ) : MONEY.includes(name) ? (
              <Field {...label} className="h-9" note={note?.(name)} error={error} input={MoneyInput} {...register(name)} />
            ) : (
              <Field {...label} className={label.multiline ? undefined : "h-9"} note={note?.(name)} error={error} {...register(name)} />
            )}
          </div>
        );
      })}
    </FieldGroup>
  );
}

"use client";

import * as React from "react";
import { CalendarIcon } from "lucide-react";
import { Field as FieldRoot, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { longDate } from "@/lib/contracts/proposal";

type Props = {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  note?: string;
  max?: string;
  disabled?: boolean;
};

/** Parse a YYYY-MM-DD string as a UTC date, matching longDate's handling. */
function parseUtc(value: string): Date | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(Date.UTC(y, m - 1, d));
}

/** Format a UTC date back to a YYYY-MM-DD string. */
function toDateString(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

/** Labelled date picker, matching Field's layout. Dates are plain YYYY-MM-DD strings, in UTC. */
export function DateField({ label, name, value, onChange, onBlur, error, note, max, disabled }: Props) {
  const [open, setOpen] = React.useState(false);
  const errorId = `${name}-error`;
  const noteId = `${name}-note`;
  const selected = parseUtc(value);
  const maxDate = max ? parseUtc(max) : undefined;

  return (
    <FieldRoot className="gap-1.5" data-invalid={!!error}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) onBlur?.();
        }}
      >
        <PopoverTrigger
          render={
            <Button
              id={name}
              type="button"
              variant="outline"
              disabled={disabled}
              aria-invalid={!!error}
              aria-describedby={[note && noteId, error && errorId].filter(Boolean).join(" ") || undefined}
              className="w-full justify-start font-normal"
            >
              <CalendarIcon className="size-4" />
              {value ? longDate(value) : <span className="text-muted-foreground">Pick a date</span>}
            </Button>
          }
        />
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={selected}
            defaultMonth={selected}
            disabled={maxDate ? { after: maxDate } : undefined}
            onSelect={(date) => {
              if (!date) return;
              onChange(toDateString(date));
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {note && <FieldDescription id={noteId}>{note}</FieldDescription>}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </FieldRoot>
  );
}

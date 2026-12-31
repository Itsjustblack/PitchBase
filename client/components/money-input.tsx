import * as React from "react";
import { Input } from "@/components/ui/input";

/** Keep digits and at most one dot, cap decimals at two places. */
function sanitize(raw: string): string {
  let out = "";
  let seenDot = false;
  let decimals = 0;
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") {
      if (seenDot) {
        if (decimals >= 2) continue;
        decimals++;
      }
      out += ch;
    } else if (ch === "." && !seenDot) {
      seenDot = true;
      out += ch;
    }
  }
  return out;
}

/** Add thousands separators to the integer part. */
function format(raw: string): string {
  const clean = sanitize(raw.replace(/,/g, ""));
  if (clean === "") return "";
  const [intPart, decPart] = clean.split(".");
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart !== undefined ? `${withCommas}.${decPart}` : withCommas;
}

function countDigits(s: string): number {
  return (s.match(/\d/g) || []).length;
}

/** Caret position that sits after the nth digit in the formatted string. */
function caretAfterDigits(s: string, n: number): number {
  if (n <= 0) return 0;
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (/\d/.test(s[i])) {
      count++;
      if (count === n) return i + 1;
    }
  }
  return s.length;
}

type Props = Omit<React.ComponentProps<typeof Input>, "type">;

/** Input that formats a number with thousands separators as the user types, keeping the caret put. */
export function MoneyInput({ ref, value, defaultValue, onChange, className, ...props }: Props) {
  const innerRef = React.useRef<HTMLInputElement>(null);

  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as React.RefObject<HTMLInputElement | null>).current = node;
    },
    [ref],
  );

  React.useEffect(() => {
    if (typeof value !== "string" || !innerRef.current) return;
    const formatted = format(value);
    if (innerRef.current.value !== formatted) innerRef.current.value = formatted;
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const caret = input.selectionStart ?? input.value.length;
    const digitsBeforeCaret = countDigits(input.value.slice(0, caret));

    const formatted = format(input.value);
    input.value = formatted;

    const newCaret = caretAfterDigits(formatted, digitsBeforeCaret);
    input.setSelectionRange(newCaret, newCaret);

    onChange?.(e);
  };

  return (
    <Input
      ref={setRefs}
      inputMode="decimal"
      autoComplete="off"
      defaultValue={typeof defaultValue === "string" ? format(defaultValue) : defaultValue}
      onChange={handleChange}
      className={className}
      {...props}
    />
  );
}

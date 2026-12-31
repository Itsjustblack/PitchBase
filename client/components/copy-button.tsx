"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Copies a value and turns into a tick for a moment, so the click is visibly answered. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      toast.success(`Copied the ${label}`);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(false), 1500);
    } catch {
      toast.error("Your browser would not let us copy that.");
    }
  };

  return (
    <Button variant="ghost" size="icon-sm" aria-label={done ? `Copied the ${label}` : `Copy the ${label}`} onClick={copy}>
      {done ? <Check className="text-success" /> : <Copy />}
    </Button>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useLeaveWarning } from "@/lib/leave-warning";
import { hasUnsaved, setAsk, useHasUnsaved } from "@/lib/unsaved";

/** Asks before a link, Back, Sign out, a reload or closing the tab would lose typing that is not saved. */
export function LeaveGuard() {
  const active = useHasUnsaved();
  const leaving = useRef(false);
  const [pending, setPending] = useState<null | (() => void)>(null);
  useLeaveWarning(active, leaving);

  // Sign out is a button, so it asks through here.
  useEffect(() => {
    setAsk((go) => setPending(() => go));
    return () => setAsk(null);
  }, []);

  useEffect(() => {
    if (!active) return;
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
      // A link that opens elsewhere leaves this page alone.
      if (!link || link.target === "_blank" || link.hasAttribute("download") || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      const { href } = link;
      setPending(() => () => void (window.location.href = href));
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [active]);

  // A second entry for the same page, so Back lands on this page first and can be asked about.
  useEffect(() => {
    if (!active || window.history.state?.guarded) return;
    const state = window.history.state;
    window.history.replaceState({ ...state, guard: true }, "");
    window.history.pushState({ ...state, guard: false, guarded: true }, "");
  }, [active]);
  useEffect(() => {
    const back = (event: PopStateEvent) => {
      if (!event.state?.guard) return;
      // Nothing to lose any more, so the extra entry is skipped.
      if (leaving.current || !hasUnsaved()) return window.history.back();
      window.history.pushState({ ...event.state, guard: false, guarded: true }, "");
      setPending(() => () => window.history.go(-2));
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  return (
    <ConfirmDialog
      open={!!pending}
      onOpenChange={(open) => !open && setPending(null)}
      title="Leave without saving?"
      description="What you typed on this page is not saved yet. If you leave now, it is lost."
      confirmLabel="Leave and lose it"
      destructive
      onConfirm={() => {
        leaving.current = true;
        pending?.();
        // The shell outlives the page, so the next page is guarded again.
        setTimeout(() => (leaving.current = false), 1000);
      }}
    />
  );
}

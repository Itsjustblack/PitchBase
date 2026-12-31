import { useEffect, type RefObject } from "react";

/** The browser asks before the tab is closed or reloaded; asked says the question has been put already. */
export function useLeaveWarning(active: boolean, asked?: RefObject<boolean>) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => void (asked?.current || event.preventDefault());
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active, asked]);
}

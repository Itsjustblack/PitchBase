import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 767px)";

function subscribe(tell: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
}

export const useIsMobile = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );

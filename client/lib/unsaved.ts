import { useEffect, useSyncExternalStore } from "react";

// Everything on screen that holds typing not saved yet; one guard in the app's shell watches it.
const unsaved = new Set<symbol>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export const hasUnsaved = () => unsaved.size > 0;

/** Marks typing as unsaved while active, so leaving the page asks first. */
export function useUnsaved(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const key = Symbol();
    unsaved.add(key);
    tell();
    return () => {
      unsaved.delete(key);
      tell();
    };
  }, [active]);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useHasUnsaved = () => useSyncExternalStore(subscribe, hasUnsaved, () => false);

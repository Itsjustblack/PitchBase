"use client";

import { Me } from "@/lib/contracts/account";
import { createContext, useContext } from "react";

export const MeContext = createContext<Me | null>(null);

/** The signed-in user, on any screen inside (app). */
export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe works only on signed-in screens");
  return me;
}

"use client";

import { useEffect, useState } from "react";

/** The token from an emailed link, taken out of the address bar at once. undefined while loading. */
export function useLinkToken() {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const found = new URLSearchParams(window.location.hash.slice(1)).get("token_hash");
    if (found) window.history.replaceState(null, "", window.location.pathname);
    // The address bar exists only in the browser, so this cannot be worked out while rendering.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken((current) => current ?? found);
  }, []);
  return token;
}

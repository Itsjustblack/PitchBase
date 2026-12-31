"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/** A proposal's address opens it, and emailed links carry tokens, so neither leaves the browser. */
function hide(event: BeforeSendEvent) {
  const url = new URL(event.url);
  url.pathname = url.pathname.replace(/^\/p\/.+/, "/p/hidden");
  url.search = "";
  url.hash = "";
  return { ...event, url: url.toString() };
}

export const PageAnalytics = () => <Analytics beforeSend={hide} />;

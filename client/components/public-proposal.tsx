"use client";

import { ClientPage } from "@/lib/contracts/client-link";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { Loading } from "@/components/loading";
import { ProposalDocument } from "@/components/proposal-document";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { env } from "@/lib/env";

/** Not api(): the client has no login, and the code goes in the body to stay out of logs. */
async function load(code: string): Promise<ClientPage> {
  const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/api/client-page`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    cache: "no-store",
  });
  if (!res.ok) throw new ApiError(res.status, "Could not load the proposal.");
  return res.json();
}

export function PublicProposal() {
  const { code } = useParams<{ code: string }>();
  const page = useQuery({ queryKey: ["client-page", code], queryFn: () => load(code) });
  const doc = page.data;
  // A link switched off while the page is open hides the copy already shown.
  const gone = page.error instanceof ApiError && page.error.status === 404;

  // Names the saved PDF after the proposal.
  useEffect(() => {
    if (doc) document.title = `${doc.title} - Pitch Base`;
  }, [doc]);

  return (
    <div className="flex flex-1 flex-col bg-muted/40 text-base print:bg-transparent">
      <main className="mx-auto grid w-full max-w-3xl content-start gap-6 p-4 sm:py-10 print:max-w-none print:p-0">
        <header className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2.5 font-semibold">
            <span className="flex size-8 items-center justify-center border border-current font-mono text-sm">P</span>
            Pitch Base
          </p>
          {doc && !gone && (
            <Button className="print:hidden" onClick={() => window.print()}>
              <Download data-icon="inline-start" /> Download PDF
            </Button>
          )}
        </header>
        <Card className="text-base print:overflow-visible print:py-0 print:ring-0">
          <CardContent className="sm:px-12 sm:py-8 print:p-0">
            {gone ? (
              <p>This proposal is not available.</p>
            ) : doc ? (
              <ProposalDocument doc={doc} />
            ) : page.isError && !page.isFetching ? (
              <div className="grid justify-items-start gap-3">
                <p role="alert">We could not load this proposal. Check your connection and try again.</p>
                <Button onClick={() => page.refetch()}>Try again</Button>
              </div>
            ) : (
              <Loading shape="document" />
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

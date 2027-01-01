"use client";

import { ClientView as View } from "@/lib/contracts/review";
import { useQuery } from "@tanstack/react-query";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { ProposalDocument } from "@/components/proposal-document";
import { StageBadge } from "@/components/stage-badge";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";

/** A colleague's finished proposal, as the client would see it. */
export function ClientView({ id }: { id: string }) {
  const view = useQuery({ queryKey: ["proposals", "client-view", id], queryFn: () => api<View>(`/api/proposals/${id}/client-view`) });
  const doc = view.data;
  if (!doc) return view.error ? <FormError message={view.error.message} /> : <Loading shape="document" />;

  return (
    <>
      <PageHeader title={doc.company}>
        <StageBadge stage={doc.stage} />
      </PageHeader>
      <Card>
        <CardContent>
          <ProposalDocument doc={doc} />
        </CardContent>
      </Card>
    </>
  );
}

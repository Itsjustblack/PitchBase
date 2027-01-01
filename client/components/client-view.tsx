"use client";

import { ClientView as View } from "@/lib/contracts/review";
import { useQuery } from "@tanstack/react-query";
import { FileQuestion, Lock } from "lucide-react";
import Link from "next/link";
import { Blocked } from "@/components/blocked";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { PageHeader } from "@/components/page-header";
import { ProposalDocument } from "@/components/proposal-document";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, ApiError } from "@/lib/api";

/** Why a proposal did not open: not yours, not there, or a fault worth another try. */
export function ProposalProblem({ error }: { error: Error }) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status !== 403 && status !== 404) return <FormError message={error.message} />;
  const actions = (
    <Button nativeButton={false} render={<Link href="/proposals" />}>
      Go to proposals
    </Button>
  );
  return status === 404 ? (
    <Blocked icon={FileQuestion} title="We can't find this proposal" actions={actions}>
      The link may be cut short or mistyped. Look for the proposal by client or company in your list.
    </Blocked>
  ) : (
    <Blocked icon={Lock} title="You can't open this proposal" actions={actions}>
      It belongs to someone else and isn&apos;t finished. You can read it once it has been approved, or ask its owner to share where it stands.
    </Blocked>
  );
}

/** A colleague's finished proposal, as the client would see it. */
export function ClientView({ id }: { id: string }) {
  const view = useQuery({ queryKey: ["proposals", "client-view", id], queryFn: () => api<View>(`/api/proposals/${id}/client-view`) });
  const doc = view.data;
  if (!doc) return view.error ? <ProposalProblem error={view.error} /> : <Loading shape="document" />;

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

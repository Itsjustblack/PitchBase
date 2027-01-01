"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { EDITABLE_STAGES } from "@/lib/contracts/edit";
import { CLIENT_FIELDS, PROJECT_FIELDS } from "@/lib/contracts/intake";
import { proposalSchema, type Proposal, type ProposalForm } from "@/lib/contracts/proposal";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { FormFields } from "@/components/form-fields";
import { Loading } from "@/components/loading";
import { MaterialCard, type MaterialHandle } from "@/components/material-card";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { hasUnsaved, useUnsaved } from "@/lib/unsaved";

const NAMES = [...CLIENT_FIELDS, ...PROJECT_FIELDS] as const;

/** Where the details and the supporting material behind a proposal are changed. */
export default function EditProposal() {
  const me = useMe();
  const { id } = useParams<{ id: string }>();
  const proposal = useQuery({ queryKey: ["proposals", "one", id], queryFn: () => api<Proposal>(`/api/proposals/${id}`) });
  const material = useRef<MaterialHandle>(null);
  const p = proposal.data;
  if (!p) return proposal.error ? <FormError message={proposal.error.message} /> : <Loading shape="form" />;

  const canEdit = me.role === "salesperson" && p.ownerId === me.id && !p.archived && EDITABLE_STAGES.includes(p.stage);

  return (
    <>
      <PageHeader title={`Edit ${p.company}`}>
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/proposals/${p.id}`} />}>
          <ArrowLeft /> Back to the proposal
        </Button>
      </PageHeader>
      {canEdit ? (
        <DetailsForm key={p.version} proposal={p} saveText={async () => material.current?.flush()} />
      ) : (
        <Alert>
          <AlertDescription>You cannot change this proposal now.</AlertDescription>
        </Alert>
      )}
      <MaterialCard key={`material-${p.id}`} ref={material} proposal={p} />
    </>
  );
}

function DetailsForm({ proposal, saveText }: { proposal: Proposal; saveText: () => Promise<void> }) {
  const router = useRouter();
  const queries = useQueryClient();
  const defaultValues = Object.fromEntries(NAMES.map((name) => [name, proposal[name]])) as ProposalForm;
  const { register, handleSubmit, control, setError, formState } = useForm({
    resolver: zodResolver(proposalSchema),
    // Nothing is marked until Save is pressed, so typing is never interrupted.
    mode: "onSubmit",
    reValidateMode: "onSubmit",
    defaultValues,
  });
  const { errors, isSubmitting, isDirty } = formState;
  const [leaving, setLeaving] = useState(false);

  useUnsaved(isDirty);

  const save = handleSubmit(async (values) => {
    try {
      // Save leaves the page, so text still in a paste box goes first.
      await saveText();
      await api(`/api/proposals/${proposal.id}`, { method: "PUT", body: JSON.stringify({ ...values, version: proposal.version }) });
      await queries.invalidateQueries({ queryKey: ["proposals"] });
      router.push(`/proposals/${proposal.id}`);
    } catch (error) {
      setError("root", { message: (error as Error).message });
      await queries.invalidateQueries({ queryKey: ["proposals"] });
    }
  });

  return (
    <Panel title="Details">
      <form onSubmit={save} noValidate className="grid gap-5">
        {proposal.stage !== "draft" && <p className="text-sm text-warning">Saving a change returns this proposal to Draft.</p>}
        <FormFields names={NAMES} register={register} control={control} errors={errors} />
        <FormError message={errors.root?.message} />
        {NAMES.some((f) => errors[f]) && <FormError message="Fix the fields marked above." />}
        <div className="flex gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Saving..." : "Save"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => (hasUnsaved() ? setLeaving(true) : router.push(`/proposals/${proposal.id}`))}
          >
            Cancel
          </Button>
        </div>
        <ConfirmDialog
          open={leaving}
          onOpenChange={setLeaving}
          title="Discard what you typed?"
          description="Nothing you typed on this page since the last save is kept."
          confirmLabel="Discard"
          destructive
          onConfirm={() => router.push(`/proposals/${proposal.id}`)}
        />
      </form>
    </Panel>
  );
}

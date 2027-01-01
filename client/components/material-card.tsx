"use client";

import { CHAR_LIMIT, CHAR_WARNING, materialProblem, STATUS_WORDS, totalChars, type MaterialItem, type MaterialKind } from "@/lib/contracts/material";
import { type Proposal } from "@/lib/contracts/proposal";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Pencil, Trash2, Type } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { Loading } from "@/components/loading";
import { MaterialInput, ofKind, type MaterialInputHandle } from "@/components/material-input";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Textarea } from "@/components/ui/textarea";
import { api, downloadFile } from "@/lib/api";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";

const count = (n: number) => n.toLocaleString("en-US");

/** How long to wait before asking again while a file is on its way to being readable. */
const SETTLING_MS = 3000;
/** True while anything on screen is still going to change by itself. */
const settling = (items?: MaterialItem[]) => !!items?.some((item) => item.status === "uploading" || item.status === "reading");

/** The two kinds, and what each one does, in the words the salesperson needs. */
const BLOCKS: { kind: MaterialKind; title: string; about: string; placeholder: string }[] = [
  {
    kind: "CLIENT_INFO",
    title: "Call notes and client information",
    about: "What the client told you. Its facts can reach the proposal.",
    placeholder: "Paste your call notes here",
  },
  {
    kind: "PAST_EXAMPLE",
    title: "Past proposals, templates and internal context",
    about: "How your team writes. Claude follows the style and tone only, and never takes a fact, price or date from it.",
    placeholder: "Paste a past proposal, a template or internal context here",
  },
];

/** Lets the form save anything still sitting in a box before it moves on. */
export type MaterialHandle = { flush: () => Promise<void> };

/** The pasted text and files behind a saved proposal. */
export function MaterialCard({ proposal, ref }: { proposal: Proposal; ref?: React.Ref<MaterialHandle> }) {
  const me = useMe();
  const path = `/api/proposals/${proposal.id}/material`;
  const queries = useQueryClient();
  const material = useQuery({
    queryKey: ["proposals", "material", proposal.id],
    queryFn: () => api<{ items: MaterialItem[] }>(path),
    // A file being read settles on its own, so keep asking until it has.
    refetchInterval: (query) => (settling(query.state.data?.items) ? SETTLING_MS : false),
  });
  const refresh = () => queries.invalidateQueries({ queryKey: ["proposals", "material", proposal.id] });
  const canEdit = me.role === "salesperson" && proposal.ownerId === me.id && proposal.stage === "draft" && !proposal.archived;
  const problem = material.data && materialProblem(material.data.items);

  return (
    <Panel title="Supporting material" className="grid gap-5">
      {problem && canEdit && <p className="text-sm text-warning">Drafting is blocked. {problem}</p>}
      <MaterialSections ref={ref} saveHere path={path} items={material.data?.items} error={material.error} canEdit={canEdit} canDownload onChange={refresh} />
    </Panel>
  );
}

type SectionProps = {
  path: string;
  items?: MaterialItem[];
  error: Error | null;
  canEdit: boolean;
  /** Gives each box its own Save, for a page with no next step to do it. */
  saveHere?: boolean;
  /** Locks editing for a while without unmounting the boxes, which would lose their text. */
  disabled?: boolean;
  canDownload?: boolean;
  onChange: () => Promise<void>;
  /** One kind only, for a form step that asks for just that one. */
  only?: MaterialKind;
  /** Told whenever this section goes from nothing readable to something, or back. */
  onReadable?: (readable: boolean) => void;
  ref?: React.Ref<MaterialHandle>;
};

/** One block per kind, so what Claude takes as fact and what it only copies in style never blur. */
export function MaterialSections({ path, items, error, canEdit, saveHere, disabled, canDownload, onChange, only, onReadable, ref }: SectionProps) {
  const boxes = useRef<Record<string, MaterialInputHandle | null>>({});
  // Each box hides the item it just saved, so the text is not shown twice.
  const [owned, setOwned] = useState<Record<string, string | null>>({});
  const hidden = Object.values(owned);
  useImperativeHandle(ref, () => ({ flush: async () => void (await Promise.all(Object.values(boxes.current).map((box) => box?.flush()))) }), []);

  // A saved file only counts once it can actually be read; a box's own unsaved text counts right away.
  const [typed, setTyped] = useState<Record<string, boolean>>({});
  const savedReadable = (items ?? []).some((item) => (!only || item.kind === only) && item.status === "ready");
  const readable = savedReadable || Object.values(typed).some(Boolean);
  useEffect(() => onReadable?.(readable), [readable, onReadable]);
  // One stable callback per kind, so a box reporting its own text does not re-render this on every keystroke.
  const onTyped = useRef<Record<string, (typed: boolean) => void>>({});
  const typedCallback = (kind: string) =>
    (onTyped.current[kind] ??= (next) => setTyped((was) => (was[kind] === next ? was : { ...was, [kind]: next })));

  const total = totalChars(items ?? []);
  const tone = total > CHAR_LIMIT ? "text-destructive" : total >= CHAR_WARNING ? "text-warning" : "text-muted-foreground";

  return (
    <div className="grid gap-5">
      <FormError message={error?.message} />
      {!items && !error && <Loading />}

      {items &&
        BLOCKS.filter((block) => !only || block.kind === only).map(({ kind, title, about, placeholder }) => (
          <section key={kind} className={cn("grid gap-3", !only && "border p-4")}>
            <div className="grid gap-1">
              {!only && <h3 className="label-mono">{title}</h3>}
              <p className="text-sm text-muted-foreground">{about}</p>
            </div>
            <MaterialList path={path} items={ofKind(items, kind, hidden)} canEdit={canEdit} disabled={disabled} canDownload={canDownload} onChange={onChange} />
            {canEdit && (
              <MaterialInput
                ref={(box) => void (boxes.current[kind] = box)}
                kind={kind}
                path={path}
                placeholder={placeholder}
                saveHere={saveHere}
                disabled={disabled}
                onOwn={(id) => setOwned((was) => ({ ...was, [kind]: id }))}
                onTyped={typedCallback(kind)}
                onChange={onChange}
              />
            )}
          </section>
        ))}

      {items && (
        <p className={cn("text-xs tabular-nums", tone)}>
          {count(total)} of {count(CHAR_LIMIT)} characters used
        </p>
      )}
    </div>
  );
}

type ListProps = {
  path: string;
  items?: MaterialItem[];
  canEdit: boolean;
  disabled?: boolean;
  canDownload?: boolean;
  onChange: () => Promise<void>;
};

/** What has been added, with Remove and Download. */
export function MaterialList({ path, items, canEdit, disabled, canDownload, onChange }: ListProps) {
  const [removing, setRemoving] = useState<MaterialItem | null>(null);
  const [editing, setEditing] = useState<MaterialItem | null>(null);
  const remove = useMutation({ mutationFn: (id: string) => api(`${path}/${id}`, { method: "DELETE" }), onSettled: onChange });
  const download = useMutation({ mutationFn: (item: MaterialItem) => downloadFile(`${path}/${item.id}/file`, item.name) });
  if (!items?.length) return <FormError message={(remove.error ?? download.error)?.message} />;

  return (
    <div className="grid gap-2">
      <FormError message={(remove.error ?? download.error)?.message} />
      <ItemGroup className="gap-2">
        {items.map((item) => (
          <Item key={item.id} variant="outline" size="sm">
            <ItemMedia variant="icon">{item.isFile ? <FileText /> : <Type />}</ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle className="break-words">{item.name}</ItemTitle>
              <ItemDescription className={item.status === "failed" ? "text-destructive" : ""}>
                {item.status === "ready" ? `${count(item.chars)} characters` : STATUS_WORDS[item.status]}
                {item.status === "failed" && item.error && `: ${item.error}`}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              {canDownload && item.isFile && item.status === "ready" && (
                <Button variant="ghost" size="icon-sm" aria-label={`Download ${item.name}`} disabled={download.isPending} onClick={() => download.mutate(item)}>
                  <Download />
                </Button>
              )}
              {canEdit && !item.isFile && item.status === "ready" && (
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${item.name}`} disabled={disabled} onClick={() => setEditing(item)}>
                  <Pencil />
                </Button>
              )}
              {/* Offered while uploading too, so an upload that stopped half-way can be cleared rather than waited out. */}
              {canEdit && (
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.name}`} disabled={disabled || remove.isPending} onClick={() => setRemoving(item)}>
                  <Trash2 />
                </Button>
              )}
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>

      {removing && (
        <ConfirmDialog
          open
          onOpenChange={(next) => !next && setRemoving(null)}
          title={`Remove "${removing.name}"?`}
          description={
            removing.status === "uploading"
              ? "This file never finished uploading. Removing it unblocks drafting, and you can add it again."
              : "Claude will not read it. You can add it again."
          }
          confirmLabel="Remove"
          destructive
          pending={remove.isPending}
          onConfirm={() => remove.mutate(removing.id)}
        />
      )}

      {editing && <EditTextDialog path={path} item={editing} onClose={() => setEditing(null)} onSaved={onChange} />}
    </div>
  );
}

/** Lets a salesperson fix a typo or paste in more, without touching the file items beside it. */
function EditTextDialog({ path, item, onClose, onSaved }: { path: string; item: MaterialItem; onClose: () => void; onSaved: () => Promise<void> }) {
  const url = `${path}/${item.id}/text`;
  const loaded = useQuery({ queryKey: ["material-text", item.id], queryFn: () => api<{ text: string }>(url) });
  // Null until the salesperson types; before that, the textarea just shows what loaded.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? loaded.data?.text ?? "";

  const save = useMutation({
    mutationFn: () => api(url, { method: "PUT", body: JSON.stringify({ text }) }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">Edit &ldquo;{item.name}&rdquo;</DialogTitle>
          <DialogDescription>Only this pasted text changes. Claude reads the new version next time.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <FormError message={(loaded.error ?? save.error)?.message} />
          {!loaded.data && !loaded.error ? <Loading /> : <Textarea rows={10} value={text} onChange={(e) => setDraft(e.target.value)} disabled={save.isPending} />}
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={save.isPending} />}>Cancel</DialogClose>
          <Button type="button" disabled={save.isPending || !loaded.data} onClick={() => save.mutate()}>
            {save.isPending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { MAX_FILE_BYTES, MAX_FILE_MB, type MaterialItem, type MaterialKind } from "@/lib/contracts/material";
import { useMutation } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import { useEffect, useImperativeHandle, useState } from "react";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useUnsaved } from "@/lib/unsaved";
import { env } from "@/lib/env";

type StartReply = { id: string; status: "ready" | "uploading"; signedUrl?: string; token?: string };

/** Puts the bytes straight to storage; our server never sees them. Resolves once Supabase has them all. */
function putToStorage(signedUrl: string, file: File, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("apikey", env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    xhr.setRequestHeader("x-upsert", "true");
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("The upload did not finish. Try again.")));
    xhr.onerror = () => reject(new Error("The upload did not finish. Try again."));
    xhr.send(file);
  });
}

/** Lets the step ahead save what is still in the box before it moves on. */
export type MaterialInputHandle = { flush: () => Promise<void> };

type Props = {
  kind: MaterialKind;
  path: string;
  placeholder: string;
  /** Ids this box owns are hidden from the list above it. */
  onOwn: (id: string | null) => void;
  disabled?: boolean;
  /** Shows a Save button, and asks before leaving with text not saved. */
  saveHere?: boolean;
  onChange: () => Promise<void>;
  /** Told whenever the box gains or loses unsaved, non-blank text. */
  onTyped?: (typed: boolean) => void;
  ref?: React.Ref<MaterialInputHandle>;
};

/** Pasted text, kept here until the step is submitted, and files that upload as soon as they are chosen. */
export function MaterialInput({ kind, path, placeholder, onOwn, disabled, saveHere, onChange, onTyped, ref }: Props) {
  const [text, setText] = useState("");
  const [mine, setMine] = useState<{ id: string; text: string } | null>(null);
  const [picker, setPicker] = useState(0);
  // Percent complete for each file still on its way to storage; a finished or failed one drops out.
  const [progress, setProgress] = useState<Record<string, { name: string; percent: number }>>({});

  // React Query calls the newest mutationFn, so this always sees the text on screen now.
  const save = useMutation({
    mutationFn: async () => {
      const next = text.trim();
      const had = mine;
      if (next === (had?.text ?? "")) return;
      // Removing first keeps the character total right, and the box still holds the text if the add fails.
      if (had) {
        await api(`${path}/${had.id}`, { method: "DELETE" });
        setMine(null);
        onOwn(null);
      }
      if (next) {
        const { id } = await api<{ id: string }>(`${path}/text`, { method: "POST", body: JSON.stringify({ requestKey: crypto.randomUUID(), kind, text: next }) });
        setMine({ id, text: next });
        onOwn(id);
      }
    },
    onSettled: onChange,
  });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const failed: string[] = [];
      // One at a time, which a small server can take.
      for (const file of files) {
        const key = crypto.randomUUID();
        try {
          if (file.size > MAX_FILE_BYTES) throw new Error(`Files can be up to ${MAX_FILE_MB} MB.`);
          setProgress((p) => ({ ...p, [key]: { name: file.name, percent: 0 } }));
          const started = await api<StartReply>(`${path}/file/start`, {
            method: "POST",
            body: JSON.stringify({ requestKey: crypto.randomUUID(), kind, name: file.name, size: file.size }),
          });
          if (started.status === "uploading" && started.signedUrl) {
            try {
              await putToStorage(started.signedUrl, file, (percent) => setProgress((p) => ({ ...p, [key]: { name: file.name, percent } })));
            } catch (error) {
              // The row exists but the bytes never arrived. Clear it now, or it blocks drafting until the sweep.
              // Only here: a failed finish may still have saved the file, so that item is left for the server to settle.
              await api(`${path}/${started.id}`, { method: "DELETE" }).catch(() => {});
              throw error;
            }
            await api(`${path}/file/${started.id}/finish`, { method: "POST" });
          }
          await onChange();
        } catch (error) {
          failed.push(`${file.name}: ${(error as Error).message}`);
        } finally {
          setProgress(({ [key]: _, ...rest }) => rest);
        }
      }
      setPicker((n) => n + 1);
      if (failed.length) throw new Error(failed.join(" "));
      // Uploaded, not added: the text is read after this, and the list says when each one is ready.
      toast.success(files.length === 1 ? `Uploaded ${files[0]!.name}. Reading it now.` : `Uploaded ${files.length} files. Reading them now.`);
    },
    onError: (error) => toast.error(error.message),
    onSettled: onChange,
  });

  // Throws when the save fails, so the step that called it stops instead of reading notes that were never stored.
  useImperativeHandle(ref, () => ({ flush: async () => void (await save.mutateAsync()) }), [save]);

  // Lets a step ahead enable itself as soon as there is something to read, before this box is saved.
  useEffect(() => {
    onTyped?.(!!text.trim());
    return () => onTyped?.(false);
  }, [text, onTyped]);

  const busy = save.isPending || upload.isPending;
  const unsaved = text.trim() !== (mine?.text ?? "");
  useUnsaved(!!saveHere && unsaved);
  const status = save.isPending ? "Saving..." : mine && text.trim() === mine.text ? "Saved" : text.trim() ? (saveHere ? "Not saved yet" : "Saved when you move on") : "";

  return (
    <div className="grid gap-2">
      <Textarea
        aria-label={placeholder}
        placeholder={placeholder}
        rows={6}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <input
          key={picker}
          id={`file-${kind}`}
          type="file"
          multiple
          accept=".pdf,.docx,.txt"
          className="sr-only"
          disabled={disabled || busy}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) upload.mutate(files);
          }}
        />
        <Button variant="outline" size="sm" disabled={disabled || busy} nativeButton={false} render={<label htmlFor={`file-${kind}`} />}>
          {upload.isPending ? <Spinner /> : <Paperclip />}
          {upload.isPending ? "Uploading..." : "Attach files"}
        </Button>
        <span className="text-xs text-muted-foreground">PDF, Word or text, up to {MAX_FILE_MB} MB each.</span>
        {status && <span className="ml-auto text-xs text-muted-foreground">{status}</span>}
        {saveHere && unsaved && (
          <Button type="button" size="sm" disabled={disabled || busy} onClick={() => save.mutate()}>
            Save text
          </Button>
        )}
      </div>
      {Object.entries(progress).map(([key, { name, percent }]) => (
        <div key={key} className="grid gap-1">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate">{name}</span>
            <span className="tabular-nums">{percent < 100 ? `${percent}%` : "Checking..."}</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
          </div>
        </div>
      ))}
      <FormError message={(save.error ?? upload.error)?.message} />
    </div>
  );
}

export const ofKind = (items: MaterialItem[] | undefined, kind: MaterialKind, hide: (string | null)[]) =>
  items?.filter((item) => item.kind === kind && !hide.includes(item.id));

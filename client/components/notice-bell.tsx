"use client";

import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/form-error";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Loading } from "@/components/loading";
import { useNotices, type NoticeList } from "@/lib/notices";
import { playNoticeChime } from "@/lib/notice-sound";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// No bulk endpoint on the server, so "mark all" fires one request per unread notice; skip it past this to avoid a request storm.
const MAX_BULK_MARK = 20;

/** Header bell: opens a sheet with every notice, unread ones highlighted. */
export function NoticeBell() {
  const [open, setOpen] = useState(false);
  const notices = useNotices();
  const queries = useQueryClient();
  const unread = notices.data?.unread ?? 0;
  const isError = notices.isError;
  const label = isError ? "Notices, could not load" : notices.data ? `Notices, ${unread} unread` : "Notices";
  const list = notices.data?.notices;
  const unreadNotices = list?.filter((n) => !n.readAt) ?? [];

  // Chime only when unread rises past a known prior count, never on first load.
  const prevUnread = useRef<number | null>(null);
  useEffect(() => {
    if (!notices.data) return;
    if (prevUnread.current !== null && unread > prevUnread.current) playNoticeChime();
    prevUnread.current = unread;
  }, [notices.data, unread]);

  const markRead = useMutation({
    mutationFn: (id: string) => api(`/api/notices/${id}/read`, { method: "POST" }),
    // Marked on screen at once: the round trip to the database takes seconds, and the reader has already opened it.
    onMutate: async (id: string) => {
      await queries.cancelQueries({ queryKey: ["notices"] });
      const kept = queries.getQueriesData<NoticeList>({ queryKey: ["notices"] });
      queries.setQueriesData<NoticeList>({ queryKey: ["notices"] }, (old) => {
        const target = old?.notices.find((n) => n.id === id && !n.readAt);
        if (!old || !target) return old;
        const readAt = new Date().toISOString();
        return { unread: Math.max(0, old.unread - 1), notices: old.notices.map((n) => (n.id === id ? { ...n, readAt } : n)) };
      });
      return { kept };
    },
    onError: (error: Error, _id, context) => {
      context?.kept.forEach(([key, data]) => queries.setQueryData(key, data));
      toast.error(`That notice is still unread: ${error.message}`);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ["notices"] }),
  });

  const markAll = () => unreadNotices.forEach((n) => markRead.mutate(n.id));

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button variant="outline" size="icon" aria-label={label} title={isError ? label : undefined} className="relative">
            <Bell />
            {(isError || unread > 0) && (
              <span className={cn("absolute -top-1.5 -right-1.5 min-w-4 px-1 text-center font-mono text-[10px] leading-4 text-background", isError ? "bg-destructive" : "bg-foreground")}>
                {isError ? "!" : unread > 99 ? "99+" : unread}
              </span>
            )}
          </Button>
        }
      />
      <SheetContent className="w-full gap-0">
        <SheetHeader className="flex-row items-center justify-between border-b">
          <div className="grid gap-0.5">
            <SheetTitle>Notices</SheetTitle>
            <SheetDescription>Newest first.</SheetDescription>
          </div>
          {unreadNotices.length > 0 && unreadNotices.length <= MAX_BULK_MARK && (
            <Button variant="outline" size="sm" className="mr-8" onClick={markAll}>
              <CheckCheck /> Mark all as read
            </Button>
          )}
        </SheetHeader>

        <SheetBody className="grid content-start gap-3 p-4">
          <FormError message={notices.error?.message} />
          {notices.isPending && <Loading />}
          {list?.length === 0 && <p className="text-sm text-muted-foreground">You have no notices.</p>}
          {!!list?.length && (
            <ul className="divide-y divide-border/25 border bg-card">
              {list.map((notice) => (
                <li key={notice.id}>
                  <Link
                    href={notice.path}
                    onClick={() => {
                      if (!notice.readAt) markRead.mutate(notice.id);
                      setOpen(false);
                    }}
                    className={cn("flex items-start gap-3 border-l-2 border-transparent p-4 hover:bg-muted", !notice.readAt && "border-l-foreground bg-accent/40")}
                  >
                    <span className={cn("mt-1.5 size-2 shrink-0", !notice.readAt && "bg-foreground")} />
                    <span className="grid min-w-0 gap-1">
                      <span className={cn("text-sm break-words", !notice.readAt && "font-medium")}>{notice.message}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {new Date(notice.createdAt).toLocaleString()}
                        {!notice.readAt && <span className="sr-only">, unread</span>}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

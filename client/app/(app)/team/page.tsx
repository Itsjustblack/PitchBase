"use client";

import { ROLES, type Role } from "@/lib/contracts/account";
import { teamMemberSchema, type TeamMember } from "@/lib/contracts/team";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormError } from "@/components/form-error";
import { InviteDialog, ROLE_LABELS } from "@/components/invite-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { cn, getInitials } from "@/lib/utils";

const STATUS = {
  invited: { label: "Invited", dot: "bg-warning" },
  joined: { label: "Joined", dot: "bg-success" },
  revoked: { label: "Revoked", dot: "bg-muted-foreground" },
};

const ROLE_FILTER: Record<string, string> = { all: "All", ...ROLE_LABELS };
const STATUS_FILTER: Record<string, string> = { all: "All", invited: "Invited", joined: "Joined", revoked: "Revoked" };
const PAGE_SIZES = [10, 20, 50];

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function Team() {
  const team = useQuery({ queryKey: ["team"], queryFn: async () => teamMemberSchema.array().parse(await api("/api/team")) });
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);

  const members = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (team.data ?? []).filter(
      (member) =>
        (role === "all" || member.role === role) &&
        (status === "all" || member.status === status) &&
        (!needle || `${member.name} ${member.email}`.toLowerCase().includes(needle)),
    );
  }, [team.data, search, role, status]);

  const pageCount = Math.max(Math.ceil(members.length / pageSize), 1);
  // A filter can leave the current page empty, so fall back to the last one.
  const current = Math.min(page, pageCount - 1);
  const visible = members.slice(current * pageSize, current * pageSize + pageSize);

  const narrow = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(0);
  };

  return (
    <Card>
      <CardHeader className="border-b has-data-[slot=card-action]:grid-cols-1 md:has-data-[slot=card-action]:grid-cols-[1fr_auto]">
        <CardTitle className="text-xl leading-none">
          <h1>Team</h1>
        </CardTitle>
        <CardDescription className="max-w-sm leading-snug">Manage who can draft, approve and send proposals.</CardDescription>
        <CardAction className="col-start-1 row-start-auto flex w-full flex-wrap justify-start gap-2 justify-self-stretch md:col-start-2 md:row-span-2 md:row-start-1 md:w-auto md:flex-nowrap md:justify-end md:justify-self-end">
          <InputGroup className="h-8 w-full md:w-64">
            <InputGroupAddon align="inline-start">
              <Search className="size-3.5" />
            </InputGroupAddon>
            <InputGroupInput className="h-8" placeholder="Search name or email..." aria-label="Search the team" value={search} onChange={(event) => narrow(setSearch)(event.target.value)} />
          </InputGroup>
          <InviteDialog />
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 px-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4">
          <div className="flex flex-wrap items-center gap-3">
            <Filter label="Role" options={ROLE_FILTER} value={role} onChange={narrow(setRole)} />
            <Filter label="Status" options={STATUS_FILTER} value={status} onChange={narrow(setStatus)} />
          </div>
          <span role="status" className="text-sm tabular-nums text-muted-foreground">
            {members.length} of {team.data?.length ?? 0} people
          </span>
        </div>

        <FormError message={team.error?.message} />

        <Table className="**:data-[slot='table-cell']:px-4 **:data-[slot='table-head']:px-4">
          <TableHeader className="[&_tr]:border-t">
            <TableRow>
              <TableHead className="py-3 font-normal">Person</TableHead>
              <TableHead className="py-3 font-normal max-sm:hidden">Role</TableHead>
              <TableHead className="py-3 font-normal max-sm:hidden">Status</TableHead>
              <TableHead className="py-3 font-normal max-md:hidden">Joined</TableHead>
              <TableHead className="py-3 text-right font-normal">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {team.isPending ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Skeleton className="size-8 shrink-0 rounded-none" />
                      <Skeleton className="h-4 w-32" />
                    </div>
                  </TableCell>
                  <TableCell className="max-sm:hidden">
                    <Skeleton className="h-4 w-16" />
                  </TableCell>
                  <TableCell className="max-sm:hidden">
                    <Skeleton className="h-4 w-20" />
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto size-8 rounded-none" />
                  </TableCell>
                </TableRow>
              ))
            ) : visible.length ? (
              visible.map((member) => <Member key={member.id} member={member} />)
            ) : (
              <Empty>{team.data?.length ? "Nobody matches those filters." : "Nobody here yet. Send the first invite."}</Empty>
            )}
          </TableBody>
        </Table>

        {members.length > PAGE_SIZES[0]! && (
          <>
            <Separator />
            <div className="flex flex-wrap items-center justify-between gap-3 px-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Label htmlFor="team-rows" className="font-normal">
                  Rows per page
                </Label>
                <Select
                  value={`${pageSize}`}
                  onValueChange={(value) => {
                    setPageSize(Number(value));
                    setPage(0);
                  }}
                >
                  <SelectTrigger size="sm" className="w-20" id="team-rows">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {PAGE_SIZES.map((size) => (
                        <SelectItem key={size} value={`${size}`}>
                          {size}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <Pagination className="mx-0 w-auto justify-end">
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      href="#"
                      text=""
                      aria-disabled={current === 0}
                      tabIndex={current === 0 ? -1 : undefined}
                      className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                      onClick={(event) => {
                        event.preventDefault();
                        setPage(Math.max(current - 1, 0));
                      }}
                    />
                  </PaginationItem>
                  {Array.from({ length: pageCount }, (_, index) => (
                    <PaginationItem key={index}>
                      <PaginationLink
                        href="#"
                        isActive={index === current}
                        onClick={(event) => {
                          event.preventDefault();
                          setPage(index);
                        }}
                      >
                        {index + 1}
                      </PaginationLink>
                    </PaginationItem>
                  ))}
                  <PaginationItem>
                    <PaginationNext
                      href="#"
                      text=""
                      aria-disabled={current >= pageCount - 1}
                      tabIndex={current >= pageCount - 1 ? -1 : undefined}
                      className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                      onClick={(event) => {
                        event.preventDefault();
                        setPage(Math.min(current + 1, pageCount - 1));
                      }}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <TableRow>
      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
        {children}
      </TableCell>
    </TableRow>
  );
}

function StatusBadge({ status }: { status: TeamMember["status"] }) {
  return (
    <Badge variant="outline" className="gap-1.5 py-1">
      <span aria-hidden className={cn("size-1.5 rounded-none", STATUS[status].dot)} />
      {STATUS[status].label}
    </Badge>
  );
}

function Filter({ label, options, value, onChange }: { label: string; options: Record<string, string>; value: string; onChange: (value: string) => void }) {
  return (
    <Select items={options} value={value} onValueChange={(next) => onChange(next ?? "all")}>
      <SelectTrigger size="sm" aria-label={`Filter by ${label.toLowerCase()}`}>
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        <SelectGroup>
          {Object.entries(options).map(([key, text]) => (
            <SelectItem key={key} value={key}>
              {text}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

type Ask = { title: string; description: string; confirmLabel: string; destructive?: boolean; run: () => void };

function Member({ member }: { member: TeamMember }) {
  const { id, email, name, role, status, joinedAt } = member;
  const me = useMe();
  const queries = useQueryClient();
  const [ask, setAsk] = useState<Ask | null>(null);

  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: object; done: string }) => api(`/api/team/${id}${path}`, { method: "POST", body: body && JSON.stringify(body) }),
    onSuccess: (_, { done }) => toast.success(done),
    onError: (error) => toast.error(error.message),
    // We may have revoked ourselves or changed our own role.
    onSettled: () => Promise.all([queries.invalidateQueries({ queryKey: ["team"] }), queries.invalidateQueries({ queryKey: ["me"] })]),
  });

  const who = name || email;
  const self = id === me.id;

  const askRevoke = () =>
    setAsk({
      title: `Revoke ${who}?`,
      description: `${self ? "This is you. You will lose access at once. Your" : "They lose access at once. Their"} proposals stay, and an admin can assign them to a salesperson.`,
      confirmLabel: "Revoke access",
      destructive: true,
      run: () => act.mutate({ path: "/revoke", done: "Access revoked" }),
    });

  const askRole = (next: Role) =>
    setAsk({
      title: `Change ${who} to ${ROLE_LABELS[next].toLowerCase()}?`,
      description:
        self
          ? "This is you. You can no longer approve or manage the team, so an owner waiting for you can swap you. Approvals you already gave still count."
          : next === "admin"
          ? "Their proposals stay theirs, but they can no longer edit or send them. An admin can assign them to a salesperson."
          : "They can no longer approve, so an owner waiting for them can swap them. Approvals already given still count. Their own proposals are theirs to edit and send again.",
      confirmLabel: `Make ${ROLE_LABELS[next].toLowerCase()}`,
      run: () => act.mutate({ path: "/role", body: { role: next }, done: "Role changed" }),
    });

  const otherRole = ROLES.find((option) => option !== role)!;

  return (
    <TableRow className="border-border/60">
      <TableCell className="py-3">
        <div className="flex items-center gap-3">
          <Avatar className="size-9">
            <AvatarFallback className="text-xs font-medium">{getInitials(who)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">{who}</p>
            {name && <p className="truncate text-muted-foreground">{email}</p>}
            {/* On a phone there is no room for their own columns, so they ride along here. */}
            <div className="mt-1.5 flex items-center gap-2 sm:hidden">
              <span className="text-muted-foreground">{ROLE_LABELS[role]}</span>
              <StatusBadge status={status} />
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="py-3 max-sm:hidden">{ROLE_LABELS[role]}</TableCell>
      <TableCell className="py-3 max-sm:hidden">
        <StatusBadge status={status} />
      </TableCell>
      <TableCell className="py-3 text-muted-foreground max-md:hidden">{joinedAt ? day(joinedAt) : "—"}</TableCell>
      <TableCell className="py-3 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={act.isPending || status === "revoked"}
            render={<Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={`Actions for ${who}`} />}
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {status === "invited" && <DropdownMenuItem onClick={() => act.mutate({ path: "/resend", done: "Invite sent again" })}>Resend invite</DropdownMenuItem>}
            <DropdownMenuItem onClick={() => askRole(otherRole)}>Make {ROLE_LABELS[otherRole].toLowerCase()}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={askRevoke}>
              Revoke access
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {ask && (
          <ConfirmDialog
            open
            onOpenChange={(next) => !next && setAsk(null)}
            title={ask.title}
            description={ask.description}
            confirmLabel={ask.confirmLabel}
            destructive={ask.destructive}
            pending={act.isPending}
            onConfirm={ask.run}
          />
        )}
      </TableCell>
    </TableRow>
  );
}

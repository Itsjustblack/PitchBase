"use client";

import { ROLES, type Role } from "@/lib/contracts/account";
import { type TeamMember } from "@/lib/contracts/team";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { ROLE_LABELS } from "@/components/invite-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";

const EFFECT: Record<Role, string> = {
  admin: "Their proposals stay theirs, but they can no longer edit or send them. An admin can assign them to a salesperson.",
  salesperson: "They can no longer approve, so an owner waiting for them can swap them. Approvals already given still count. Their own proposals are theirs to edit and send again.",
};

/** Picks a new role for someone else; the server refuses your own. */
export function ChangeRoleDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const queries = useQueryClient();
  const [role, setRole] = useState<Role>(member.role);
  const same = role === member.role;
  const change = useMutation({
    mutationFn: () => api(`/api/team/${member.id}/role`, { method: "POST", body: JSON.stringify({ role }) }),
    onSuccess: () => {
      toast.success("Role changed");
      onClose();
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ["team"] }),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !change.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change role</DialogTitle>
          <DialogDescription>Pick what {member.name || member.email} can do.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <FormError message={change.error?.message} />
          <Label htmlFor="new-role">Role</Label>
          <Select items={ROLE_LABELS} value={role} onValueChange={(next) => setRole(next as Role)}>
            <SelectTrigger id="new-role" className="h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {ROLES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {ROLE_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{same ? "This is their role now." : EFFECT[role]}</p>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={change.isPending} />}>Cancel</DialogClose>
          <Button disabled={same || change.isPending} onClick={() => change.mutate()}>
            {change.isPending ? "Saving..." : "Change role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

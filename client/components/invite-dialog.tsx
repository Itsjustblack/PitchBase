"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ROLES, type Role } from "@/lib/contracts/account";
import { inviteSchema } from "@/lib/contracts/team";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";

export const ROLE_LABELS: Record<Role, string> = { admin: "Admin", salesperson: "Salesperson" };

export function InviteDialog() {
  const [open, setOpen] = useState(false);
  const queries = useQueryClient();
  const { register, handleSubmit, reset, control, setError, formState } = useForm({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", role: "salesperson" as Role },
  });
  const { errors, isSubmitting } = formState;

  const submit = handleSubmit(async (values) => {
    let sent = false;
    try {
      await api("/api/team", { method: "POST", body: JSON.stringify(values) });
      sent = true;
    } catch (error) {
      setError("root", { message: (error as Error).message });
    }
    // Even a failed send can have added the person.
    await queries.invalidateQueries({ queryKey: ["team"] });
    if (!sent) return;
    toast.success(`Invite sent to ${values.email}`);
    reset();
    setOpen(false);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>
        <Plus /> Invite
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Invite someone</DialogTitle>
            <DialogDescription>We email them a link to pick a password and join. The link works once.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <FormError message={errors.root?.message} />
            <Field label="Email" type="email" placeholder="them@pitchbase.com" autoComplete="off" className="h-9" error={errors.email?.message} {...register("email")} />
            <div className="grid gap-1.5">
              <Label htmlFor="invite-role">Role</Label>
              <Controller
                control={control}
                name="role"
                render={({ field }) => (
                  <Select items={ROLE_LABELS} value={field.value} onValueChange={(role) => field.onChange(role as Role)}>
                    <SelectTrigger id="invite-role" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {ROLES.map((role) => (
                          <SelectItem key={role} value={role}>
                            {ROLE_LABELS[role]}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-xs text-muted-foreground">An admin manages the team and approves. A salesperson drafts and sends their own proposals.</p>
            </div>
          </div>

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Inviting..." : "Send invite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

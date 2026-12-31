"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { joinSchema } from "@/lib/contracts/team";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { api, type ApiError } from "@/lib/api";
import { useLinkToken } from "@/lib/link-token";
import { clearSession, getSession, openLink, signIn } from "@/lib/session";

/** Where the invite email lands. The one-use token is spent only on submit, so mail scanners cannot use it up. */
export default function Join() {
  const router = useRouter();
  const token = useLinkToken();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(joinSchema),
    defaultValues: { name: "", email: "", password: "" },
  });
  const { errors, isSubmitting } = formState;

  const submit = handleSubmit(async (values) => {
    const fail = (message: string) => setError("root", { message });
    let refused: ApiError | undefined;
    if (token) await openLink(token).catch((error: ApiError) => (refused = error));
    // On a second try the link is already spent, but we are still signed in from the first.
    if (!getSession()) {
      // 400 means the link itself; anything else, such as no connection, says its own.
      if (refused && refused.status !== 400) return fail(refused.message);
      return fail("This invite link has expired or was already used. Ask an admin to resend it.");
    }
    try {
      await api("/api/join", { method: "POST", body: JSON.stringify(values) });
    } catch (error) {
      return fail((error as Error).message);
    }
    // Saving the password ends the link's session, so sign in with the new one.
    try {
      await signIn(values);
    } catch (error) {
      clearSession();
      return fail(`You have joined. Go to the sign-in screen. ${(error as Error).message}`);
    }
    toast.success("Welcome");
    router.replace("/proposals");
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <h1 className="text-lg font-semibold">Join the team</h1>
      <p className="text-sm text-muted-foreground">Use the email address your invite was sent to. Your name appears on your proposals.</p>
      <FormError message={errors.root?.message} />
      <Field label="Name" autoComplete="name" error={errors.name?.message} {...register("name")} />
      <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
      <Field label="Password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Joining..." : "Join"}
      </Button>
    </form>
  );
}

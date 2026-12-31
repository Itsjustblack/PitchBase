"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { setPasswordSchema } from "@/lib/contracts/account";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { useLinkToken } from "@/lib/link-token";
import { setPassword } from "@/lib/session";

/** Where the emailed link lands. The one-use token is spent only on submit, so mail scanners cannot use it up. */
export default function SetPassword() {
  const router = useRouter();
  const token = useLinkToken();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(setPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });
  const { errors, isSubmitting } = formState;

  const submit = handleSubmit(async (values) => {
    try {
      await setPassword({ token: token!, ...values });
    } catch (error) {
      return setError("root", { message: (error as Error).message });
    }
    toast.success("Password saved");
    router.replace("/proposals");
  });

  const newLink = (
    <Link href="/forgot-password" className="text-sm underline underline-offset-4">
      Send a new link
    </Link>
  );
  if (token === undefined) return <p className="text-sm text-muted-foreground">Checking your link...</p>;
  if (token === null)
    return (
      <>
        <FormError message="Open the link in your email again, or ask for a new one." />
        {newLink}
      </>
    );

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <h1 className="text-lg font-semibold">Set password</h1>
      <FormError message={errors.root?.message} />
      <Field label="New password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
      <Field label="Repeat password" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register("confirm")} />
      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Saving..." : "Save password"}
      </Button>
      {errors.root && newLink}
    </form>
  );
}

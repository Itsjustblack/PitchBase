"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { forgotPasswordSchema } from "@/lib/contracts/account";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { Field } from "@/components/field";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { forgotPassword } from "@/lib/session";

export default function ForgotPassword() {
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });
  const { errors, isSubmitting, isSubmitSuccessful } = formState;

  const submit = handleSubmit(async ({ email }) => {
    await forgotPassword(email).catch((error: Error) => setError("root", { message: error.message }));
  });

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <h1 className="text-lg font-semibold">Forgot password</h1>
      <FormError message={errors.root?.message} />
      {isSubmitSuccessful && !errors.root ? (
        // The same words whether or not the email has an account.
        <p role="status" className="text-sm">
          If that email has an account, we sent it a link to set a new password.
        </p>
      ) : (
        <>
          <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? "Sending..." : "Send link"}
          </Button>
        </>
      )}
      <Link href="/sign-in" className="text-sm underline underline-offset-4">
        Back to sign in
      </Link>
    </form>
  );
}

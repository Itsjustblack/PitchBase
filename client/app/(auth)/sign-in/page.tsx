"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { signInSchema } from "@/lib/contracts/account";
import { nextPath } from "@/lib/contracts/next-path";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { Field } from "@/components/field";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { signIn, useSession } from "@/lib/session";

export default function SignIn() {
  const router = useRouter();
  const session = useSession();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = formState;

  useEffect(() => {
    if (session) router.replace(nextPath(new URLSearchParams(window.location.search).get("next")));
  }, [session, router]);

  const submit = handleSubmit(async (values) => {
    await signIn(values).catch((error: Error) => setError("root", { message: error.message }));
  });

  return (
    <div className="space-y-8">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-medium">Login to your account</h1>
        <p className="text-sm text-muted-foreground">Please enter your details to login.</p>
      </div>

      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormError message={errors.root?.message} />
        <Field label="Email Address" type="email" placeholder="you@example.com" autoComplete="email" className="h-9" error={errors.email?.message} {...register("email")} />
        <Field label="Password" type="password" placeholder="••••••••" autoComplete="current-password" className="h-9" error={errors.password?.message} {...register("password")} />
        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Logging in..." : "Login"}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        Forgot your password?{" "}
        <Link href="/forgot-password" className="text-foreground">
          Email me a link
        </Link>
      </p>
    </div>
  );
}

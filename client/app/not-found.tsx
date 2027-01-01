"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadingScreen } from "@/components/loading";
import { useSession } from "@/lib/session";

/** A page that does not exist sends you to your proposals, or to sign in. */
export default function NotFound() {
  const session = useSession();
  const router = useRouter();

  useEffect(() => {
    if (session !== undefined) router.replace(session ? "/proposals" : "/sign-in");
  }, [session, router]);

  return <LoadingScreen />;
}

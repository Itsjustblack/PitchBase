"use client";

import { meSchema } from "@/lib/contracts/account";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { AppNav } from "@/components/app-nav";
import { Loading } from "@/components/loading";
import { NoticeBell } from "@/components/notice-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { api, ApiError } from "@/lib/api";
import { MeContext } from "@/lib/me";
import { navFor } from "@/lib/nav";
import { signOut, useSession } from "@/lib/session";

/** The shell around every signed-in screen. The server still checks every request. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const queries = useQueryClient();
  const current = navFor(usePathname());

  useEffect(() => {
    if (session !== null) return;
    queries.clear();
    // Remember the page, such as one an email linked to.
    router.replace(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [session, queries, router]);

  const me = useQuery({
    queryKey: ["me", session?.userId],
    queryFn: async () => meSchema.parse(await api("/api/me")),
    enabled: !!session,
  });
  const refused = me.error instanceof ApiError && me.error.status === 403;

  // A refusal wins over the copy kept from before the user was revoked.
  if (refused || (!me.data && me.error))
    return (
      <main className="mx-auto grid w-full max-w-md gap-3 p-6">
        <Alert variant="destructive">
          <AlertTitle>{refused ? "No access" : "Could not load your account"}</AlertTitle>
          <AlertDescription>{me.error!.message}</AlertDescription>
        </Alert>
        {!refused && <Button onClick={() => me.refetch()}>Try again</Button>}
        <Button variant="outline" onClick={signOut}>
          Sign out
        </Button>
      </main>
    );

  if (!session || !me.data) return <Loading className="h-dvh" />;

  return (
    <MeContext.Provider value={me.data}>
      <SidebarProvider>
        <AppNav />
        <SidebarInset className="min-w-0 bg-muted/40 dark:bg-background">
          <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background px-4 md:px-6 print:hidden">
            <SidebarTrigger className="-ml-1.5" />
            <span className="label-mono mr-auto truncate">{current?.label ?? "Pitch Base"}</span>
            <NoticeBell />
            <ThemeToggle />
          </header>
          <div className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] content-start gap-6 p-4 md:p-6">
            {current && !current.roles.includes(me.data.role) ? (
              <Alert>
                <AlertDescription>Your role cannot open this page.</AlertDescription>
              </Alert>
            ) : (
              children
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </MeContext.Provider>
  );
}

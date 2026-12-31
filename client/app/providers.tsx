"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";

export function Providers({ children }: { children: React.ReactNode }) {
	const [client] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: {
						// A refusal (4xx) will not change on a second try.
						retry: (count, error) =>
							count < 2 &&
							!(
								error instanceof ApiError &&
								error.status >= 400 &&
								error.status < 500
							),
					},
				},
			}),
	);
	// The client's page is always light: they cannot switch it back.
	const forced = usePathname().startsWith("/p/") ? "light" : undefined;
	return (
		<ThemeProvider
			attribute="class"
			defaultTheme="light"
			enableColorScheme={false}
			disableTransitionOnChange
			forcedTheme={forced}
		>
			<QueryClientProvider client={client}>
				<TooltipProvider>{children}</TooltipProvider>
				<Toaster position="top-right" />
			</QueryClientProvider>
		</ThemeProvider>
	);
}

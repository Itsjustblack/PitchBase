import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { PageAnalytics } from "@/components/analytics";

const geist = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({
	variable: "--font-geist-mono",
	subsets: ["latin"],
});

export const metadata: Metadata = {
	title: "Pitch Base",
	description: "Draft, approve and send client proposals",
};

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		// The theme class is set before React starts, so the server's copy differs.
		<html
			lang="en"
			suppressHydrationWarning
			className={`${geist.variable} ${geistMono.variable} h-full antialiased`}
		>
			<body className="flex min-h-full flex-col">
				<Providers>{children}</Providers>
				<PageAnalytics />
			</body>
		</html>
	);
}

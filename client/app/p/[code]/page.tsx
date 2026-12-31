import type { Metadata } from "next";
import { PublicProposal } from "@/components/public-proposal";

export const metadata: Metadata = {
  title: "Proposal from Pitch Base",
  description: "A proposal from Pitch Base",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** The client's page: no login, outside the app's shell. */
export default function ClientPage() {
  return <PublicProposal />;
}

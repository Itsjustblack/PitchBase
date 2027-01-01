import { escapeHtml } from "@/services/notice/notify";

type Details = { clientName: string; company: string; title: string; salesperson: string; link: string };

// Names are one line each, so they cannot reshape the email.
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The body of `assets/client-email-template.md`, signed by PitchBase, as plain text and HTML. */
export function clientEmail({ clientName, company, title, salesperson, link }: Details) {
  const paragraphs = [
    `Hi ${oneLine(clientName)},`,
    "Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.",
    `You can view the proposal here: ${link}`,
    "This document outlines the project scope, timeline, pricing details, and recommended approach.",
    "If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.",
    "Looking forward to hearing your thoughts.",
    "Best regards,",
    oneLine(salesperson),
    "PitchBase",
  ];
  const anchor = `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`;
  return {
    // The title tells two proposals for one company apart in the inbox.
    subject: `Proposal for ${oneLine(company)}${title && `: ${oneLine(title)}`}`,
    text: paragraphs.join("\n\n"),
    html: paragraphs.map((p) => `<p>${escapeHtml(p).replace(escapeHtml(link), anchor)}</p>`).join("\n"),
  };
}

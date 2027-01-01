export const SendingMessages = {
  ONLY_OWNER_CAN_SEND: "Only the owner can send a proposal.",
  ONLY_OWNER_OR_ADMIN_CAN_SETTLE: "Only the owner or an admin can settle this.",
  ALREADY_HAS_RESULT: "This send already has a result. Reload the page.",
  // Why a proposal may not be sent.
  ONLY_APPROVED_OR_SENT: "Only an approved proposal, or one already sent, can be sent.",
  LINK_OFF: "The client link is switched off. Ask an admin to switch it on first.",
  NO_REVIEWERS: "Nobody has been asked to approve this proposal.",
  OWNER_IS_REVIEWER: "The owner cannot be a reviewer. Send it for review again.",
  NOT_ALL_APPROVED: "Not every reviewer has approved this version.",
  // Why an email did not go.
  NO_ANSWER: "Resend did not give a clear answer, so the client may or may not have the email. Check before doing anything.",
  TOO_BUSY: "Resend was too busy and refused every try.",
  DAILY_QUOTA: "The daily email limit is used up. Try again tomorrow.",
  MONTHLY_QUOTA: "The monthly email limit is used up. Ask an admin to check the Resend plan.",
  BAD_KEY: "Resend did not accept our key. Ask an admin to check it.",
  refused: (message: string) => `Resend refused the email: ${message}`,
  SUPPRESSED: "Resend did not send it, because this address bounced or complained before. Check the address, or ask an admin to remove it from Resend's suppression list.",
  couldNotSend: (reason: string) => `Resend could not send the email${reason}.`,
  bounced: (said: string) => `The client's mail server rejected the email. Check the address.${said}`,
  // The same, as people read it.
  ADDRESS_PLAIN: "The client's email address was not accepted. Check it for mistakes.",
  ACCOUNT_PLAIN: "Our email account needs attention. Ask an admin to check it.",
  REFUSED_PLAIN: "The email service refused it. Try again, or ask an admin for help.",
  TOO_BUSY_PLAIN: "The email service is too busy. Try again in a few minutes.",
  LIMIT_PLAIN: "We have reached our email limit. Try again tomorrow, or ask an admin.",
  NO_ANSWER_PLAIN: "We cannot tell whether it arrived. Ask the client before you send it again.",
  BOUNCED_PLAIN: "The client's mail server rejected it. Check the email address.",
  BLOCKED_PLAIN: "This address turned away an earlier email. Check it, or ask an admin to unblock it.",
  FAILED_PLAIN: "The email service could not send it. Try again later.",
  // Webhooks.
  WEBHOOKS_OFF: "Webhooks are off: RESEND_WEBHOOK_SECRET is not set.",
  BAD_SIGNATURE: "The signature is not valid.",
} as const;

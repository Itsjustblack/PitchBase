import { DraftMessages } from "@/messages/draft";

export const IntakeMessages = {
  FILE_STILL_UPLOADING: "A file is still uploading. Try again in a moment.",
  ALREADY_READING: "Claude is already reading your notes. Try again in a moment.",
  readFailed: (reason: string) => `${reason} ${reason === DraftMessages.CLAUDE_KEY_REFUSED ? "You can fill" : "Try again, or fill"} in the form yourself.`,
} as const;

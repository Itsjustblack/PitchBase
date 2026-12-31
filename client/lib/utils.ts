import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** Two letters for an avatar: initials from a name, or the start of an email. */
export function getInitials(nameOrEmail: string) {
  const words = nameOrEmail.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return (words[0][0]! + words[words.length - 1]![0]!).toUpperCase();
  return nameOrEmail.slice(0, 2).toUpperCase();
}

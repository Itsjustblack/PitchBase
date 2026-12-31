const HOME = "/proposals";
const OURS = "http://app.invalid";

/** The page to open after sign-in; anything that could leave our site gives the proposal list. */
export function nextPath(next: string | null): string {
  if (!next?.startsWith("/") || !URL.canParse(next, OURS)) return HOME;
  // Parsed as a browser would, so tricks such as /\evil.com show their real site.
  const url = new URL(next, OURS);
  const path = url.pathname + url.search + url.hash;
  return url.origin === OURS && !path.startsWith("//") ? path : HOME;
}

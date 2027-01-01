/** Page numbers to offer: the first, the last and those around the current one. null marks a gap. */
export function pageList(page: number, pages: number): (number | null)[] {
  const near = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);
  return near.flatMap((n, i) => {
    const missing = n - (near[i - 1] ?? n - 1) - 1;
    // A gap of one page shows that page, as dots would take the same room.
    return missing === 0 ? [n] : missing === 1 ? [n - 1, n] : [null, n];
  });
}

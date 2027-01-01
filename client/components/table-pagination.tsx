"use client";

import { type MouseEvent } from "react";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { pageList } from "@/lib/pages";

type Props = {
  /** Counted from 1. */
  page: number;
  limit: number;
  limits: readonly number[];
  total: number;
  onPage: (page: number) => void;
  onLimit: (limit: number) => void;
};

const END = "aria-disabled:pointer-events-none aria-disabled:opacity-50";

/** Which rows are showing, how many to show, and the page numbers, for a table the server pages. */
export function TablePagination({ page, limit, limits, total, onPage, onLimit }: Props) {
  const pages = Math.max(Math.ceil(total / limit), 1);
  const go = (to: number) => (event: MouseEvent) => {
    event.preventDefault();
    if (to >= 1 && to <= pages && to !== page) onPage(to);
  };
  const first = page <= 1;
  const last = page >= pages;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <span id="rows-per-page">Rows per page</span>
          <Select value={`${limit}`} onValueChange={(value) => onLimit(Number(value))}>
            <SelectTrigger size="sm" aria-labelledby="rows-per-page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {limits.map((size) => (
                  <SelectItem key={size} value={`${size}`}>
                    {size}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <span>
          {Math.min((page - 1) * limit + 1, total)} to {Math.min(page * limit, total)} of {total}
        </span>
      </div>
      <Pagination className="mx-0 w-auto justify-start sm:justify-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious href="#" text="" aria-disabled={first} tabIndex={first ? -1 : undefined} className={END} onClick={go(page - 1)} />
          </PaginationItem>
          {pageList(page, pages).map((n, i) => (
            <PaginationItem key={n ?? `gap-${i}`}>
              {n === null ? (
                <PaginationEllipsis />
              ) : (
                <PaginationLink href="#" aria-label={`Page ${n}`} isActive={n === page} onClick={go(n)}>
                  {n}
                </PaginationLink>
              )}
            </PaginationItem>
          ))}
          <PaginationItem>
            <PaginationNext href="#" text="" aria-disabled={last} tabIndex={last ? -1 : undefined} className={END} onClick={go(page + 1)} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}

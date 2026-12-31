import { noticeListSchema, type NoticeList } from "@/lib/contracts/notices";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useMe } from "./me";

export type { NoticeList };

/** The signed-in user's notices, checked again every 30 seconds. */
export function useNotices() {
  const me = useMe();
  return useQuery({
    queryKey: ["notices", me.id],
    queryFn: async () => noticeListSchema.parse(await api("/api/notices")),
    refetchInterval: 30_000,
  });
}

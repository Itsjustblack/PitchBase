import type { MaterialItem } from "@/contracts/material";
import type { Material } from "@/generated/prisma/client";

export const toItem = (m: Material): MaterialItem => ({
  id: m.id,
  name: m.name,
  kind: m.kind,
  status: m.status as MaterialItem["status"],
  isFile: !!m.fileType,
  chars: m.chars,
  error: m.error,
});

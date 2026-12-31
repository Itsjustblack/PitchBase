import { ROLES, type Role } from "@/lib/contracts/account";
import { Activity, FileText, History, LayoutDashboard, Users, type LucideIcon } from "lucide-react";

/** One line per screen: it shows in the menu and is closed to other roles. */
export const NAV: { href: string; label: string; icon: LucideIcon; roles: readonly Role[] }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["admin"] },
  { href: "/proposals", label: "Proposals", icon: FileText, roles: ROLES },
  { href: "/team", label: "Team", icon: Users, roles: ["admin"] },
  { href: "/activity", label: "Activity log", icon: History, roles: ROLES },
  { href: "/health", label: "Status", icon: Activity, roles: ["admin"] },
];

/** The menu entry a path belongs to, including its sub-pages. */
export const navFor = (path: string) => NAV.find((item) => path === item.href || path.startsWith(`${item.href}/`));

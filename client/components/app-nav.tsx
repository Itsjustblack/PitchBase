"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useMe } from "@/lib/me";
import { NAV, navFor } from "@/lib/nav";
import { signOut } from "@/lib/session";
import { leaveSafely } from "@/lib/unsaved";
import { Brand } from "./brand";

/** Black sidebar on a laptop, which folds to icons; a drawer on a phone. */
export function AppNav() {
  const me = useMe();
  const { setOpenMobile } = useSidebar();
  const current = navFor(usePathname());
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border">
        <Brand />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label="Main">
            <SidebarMenu className="gap-1">
              {NAV.filter((item) => item.roles.includes(me.role)).map(({ href, label, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    tooltip={label}
                    isActive={current?.href === href}
                    className="data-active:bg-sidebar-foreground data-active:text-sidebar data-active:hover:bg-sidebar-foreground data-active:hover:text-sidebar"
                    render={<Link href={href} aria-current={current?.href === href ? "page" : undefined} onClick={() => setOpenMobile(false)} />}
                  >
                    <Icon />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">
        <div className="min-w-0 px-2 py-1 group-data-[collapsible=icon]:hidden">
          <p className="truncate text-sm font-medium">{me.name}</p>
          <p className="label-mono opacity-70">{me.role}</p>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Sign out" onClick={() => leaveSafely(() => void signOut())}>
              <LogOut />
              <span>Sign out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

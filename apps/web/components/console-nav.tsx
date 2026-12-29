"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@repo/ui/components/button";
import { cn } from "@repo/ui/lib/utils";
import { NAV_ITEMS } from "../lib/nav";

export function ConsoleNav() {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1">
      {NAV_ITEMS.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Button
            asChild
            className={cn(
              active && "bg-primary/10 text-primary hover:bg-primary/10",
            )}
            key={item.href}
            size="sm"
            variant="ghost"
          >
            <Link href={item.href}>{item.label}</Link>
          </Button>
        );
      })}
    </nav>
  );
}

export function ConsoleNavStatic() {
  return (
    <nav className="flex items-center gap-1">
      {NAV_ITEMS.map((item) => (
        <Button asChild key={item.href} size="sm" variant="ghost">
          <Link href={item.href}>{item.label}</Link>
        </Button>
      ))}
    </nav>
  );
}

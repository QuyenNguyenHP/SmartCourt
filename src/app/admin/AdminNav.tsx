"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin/today", label: "Hôm nay" },
  { href: "/admin/calendar", label: "Lịch sân" },
  { href: "/admin/series", label: "Lịch cố định" },
  { href: "/admin/reports", label: "Báo cáo" },
  { href: "/admin/expenses", label: "Chi phí" },
  { href: "/admin/courts", label: "Sân & giới thiệu" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto px-1">
      {ITEMS.map((i) => {
        const active =
          path.startsWith(i.href) || (i.href === "/admin/calendar" && path.startsWith("/admin/day")) ||
          (i.href === "/admin/reports" && path.startsWith("/admin/bookings"));
        return (
          <Link
            key={i.href}
            href={i.href}
            className={`relative shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition ${
              active ? "text-dq-cyan" : "text-dq-mut hover:text-dq-txt"
            }`}
          >
            {i.label}
            {active && (
              <span className="absolute inset-x-3 -bottom-[11px] h-px bg-dq-cyan shadow-[0_0_8px_#4fc3f7]" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

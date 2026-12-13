import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser, isOwner, ROLE_LABEL } from "@/lib/auth";
import { logoutAction } from "../login/actions";

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  const role = isOwner(user) ? ROLE_LABEL.owner : ROLE_LABEL[user.memberships[0]?.role ?? "reception"];
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="hidden text-zinc-300 sm:inline">
        {user.name} · {role}
      </span>
      <form action={logoutAction}>
        <button className="rounded-md border border-white/20 px-2.5 py-1 hover:bg-white/10">Đăng xuất</button>
      </form>
    </div>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="bg-zinc-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <nav className="flex items-center gap-5 text-sm">
            <span className="font-bold text-emerald-400">SmartCourt</span>
            <Link href="/admin/today" className="hover:text-emerald-300">
              Hôm nay
            </Link>
            <Link href="/admin/reports" className="hover:text-emerald-300">
              Báo cáo
            </Link>
          </nav>
          <Suspense fallback={null}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

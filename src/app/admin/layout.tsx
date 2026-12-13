import { Suspense } from "react";
import { Logo } from "@/components/brand";
import { getCurrentUser, isOwner, ROLE_LABEL } from "@/lib/auth";
import { logoutAction } from "../login/actions";
import { AdminNav } from "./AdminNav";

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  const role = isOwner(user) ? ROLE_LABEL.owner : ROLE_LABEL[user.memberships[0]?.role ?? "reception"];
  return (
    <div className="flex items-center gap-2">
      <span className="status hidden sm:inline-flex">
        <span className="dot" />
        {user.name} · <span className="text-dq-mut">{role}</span>
      </span>
      <form action={logoutAction}>
        <button className="btn sm">Đăng xuất</button>
      </form>
    </div>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b border-dq-line bg-dq-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-3 pb-2.5">
          <div className="flex items-center gap-3">
            <Logo href="/admin/today" />
            <span className="chip cyan hidden sm:inline-flex">CONSOLE</span>
          </div>
          <div className="order-last w-full lg:order-none lg:w-auto lg:flex-1">
            <AdminNav />
          </div>
          <Suspense fallback={null}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-4 py-5">{children}</main>
    </div>
  );
}

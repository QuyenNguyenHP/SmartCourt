import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Đăng nhập quản trị" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-sm font-semibold tracking-wide text-emerald-700">SmartCourt</p>
        <h1 className="mt-1 text-2xl font-bold">Đăng nhập quản trị</h1>
        <p className="mt-1 mb-6 text-sm text-zinc-500">Dành cho nhân viên và chủ chuỗi.</p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}

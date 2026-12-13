import { Suspense } from "react";
import type { Metadata } from "next";
import { Logo } from "@/components/brand";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Đăng nhập quản trị" };

export default function LoginPage() {
  return (
    <>
      <div className="dq-floor" aria-hidden />
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex justify-center">
            <Logo size="lg" />
          </div>
          <div className="panel accent rise p-6">
            <p className="tag">Console · Nhân viên</p>
            <h1 className="mt-1 text-2xl font-bold">Đăng nhập quản trị</h1>
            <p className="mt-1 mb-6 text-sm text-dq-mut">Dành cho chủ chuỗi, quản lý, lễ tân và kế toán.</p>
            <Suspense fallback={null}>
              <LoginForm />
            </Suspense>
          </div>
        </div>
      </main>
    </>
  );
}

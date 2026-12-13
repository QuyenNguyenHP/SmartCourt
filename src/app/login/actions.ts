"use server";

import { redirect } from "next/navigation";
import { login, logout } from "@/lib/auth";

export type LoginState = { error?: string; email?: string };

function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  // Chỉ cho phép quay lại trang nội bộ trong khu quản trị.
  return next.startsWith("/admin") && !next.startsWith("//") ? next : "/admin/today";
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Nhập tên đăng nhập và mật khẩu.", email };

  const result = await login(email, password);
  if (!result.ok) return { error: result.error, email };
  redirect(safeNext(formData.get("next")));
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

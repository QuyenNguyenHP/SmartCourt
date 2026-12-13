import "server-only";
import { notFound } from "next/navigation";
import { accessibleBranches, requireUser, type AdminBranch, type CurrentUser, type Role } from "./auth";
import { localNow } from "./time";
import { getBranchById, type Branch } from "./schedule";
import { BookingError } from "./schedule";

export const TZ = "Asia/Ho_Chi_Minh";

/** Ai được làm gì (SmartCourt_Plan.md, mục 08 "Quyền sử dụng"). */
export const CAN = {
  bookings: ["owner", "manager", "reception"] as Role[], // tạo đơn tại quầy, xác nhận, hủy
  maintenance: ["owner", "manager", "reception"] as Role[],
  reports: ["owner", "manager", "accountant"] as Role[],
  expenses: ["owner", "manager", "accountant"] as Role[],
  courts: ["owner", "manager"] as Role[], // cấu hình sân, camera, phụ phí
};

export type AdminContext = {
  user: CurrentUser;
  branches: AdminBranch[];
  organizationId: string;
  isOwner: boolean;
  today: string;
};

export async function adminContext(): Promise<AdminContext> {
  const user = await requireUser();
  const branches = accessibleBranches(user);
  const organizationId = user.memberships[0]?.organizationId ?? "";
  return {
    user,
    branches,
    organizationId,
    isOwner: user.memberships.some((m) => m.role === "owner"),
    today: localNow(TZ).date,
  };
}

export function branchesWith(ctx: AdminContext, roles: Role[]) {
  return ctx.branches.filter((b) => roles.includes(b.role));
}

/** Chi nhánh được chọn trên URL; chặn khi không thuộc phạm vi (kể cả khi tự sửa URL). */
export function pickBranch(ctx: AdminContext, code: string | undefined, roles?: Role[]): Branch {
  const pool = roles ? branchesWith(ctx, roles) : ctx.branches;
  const found = pool.find((b) => b.code === code?.toUpperCase()) ?? pool[0];
  if (!found) notFound();
  return getBranchById(found.id)!;
}

export function requireRole(ctx: AdminContext, branchId: string, roles: Role[]) {
  const b = ctx.branches.find((x) => x.id === branchId);
  if (!b || !roles.includes(b.role)) throw new BookingError("FORBIDDEN", "Bạn không có quyền với chi nhánh này.");
  return b;
}

type SP = Record<string, string | string[] | undefined>;
export const sp1 = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};

export function isMonth(v: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export const vnd = (n: number) => n.toLocaleString("vi-VN");
export const hours = (min: number) => (Math.round((min / 60) * 10) / 10).toLocaleString("vi-VN");
export const pct = (v: number | null) => (v === null ? "N/A" : `${(Math.round(v * 1000) / 10).toLocaleString("vi-VN")}%`);

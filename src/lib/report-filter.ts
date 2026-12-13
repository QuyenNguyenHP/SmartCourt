import "server-only";
import { adminContext, branchesWith, CAN, isMonth, sp1 } from "./admin";
import { db } from "./db";
import type { BookingSource, PaymentMethod } from "./booking";
import { BookingError } from "./schedule";
import type { ReportFilter } from "./reports";

type SP = Record<string, string | string[] | undefined>;

export const SOURCE_LABEL: Record<BookingSource, string> = { web: "Web", counter: "Tại quầy", assistant: "Trợ lý AI" };

/** Đọc bộ lọc báo cáo từ URL và giới hạn theo quyền của người xem. */
export async function reportFilter(sp: SP) {
  const ctx = await adminContext();
  const allowed = branchesWith(ctx, CAN.reports);
  if (allowed.length === 0) throw new BookingError("FORBIDDEN", "Tài khoản của bạn không xem được báo cáo.");
  const month = isMonth(sp1(sp, "month")) ? sp1(sp, "month") : ctx.today.slice(0, 7);
  const branchCode = sp1(sp, "branch").toUpperCase();
  const branch = allowed.find((b) => b.code === branchCode);
  const branchIds = branch ? [branch.id] : allowed.map((b) => b.id);
  const courtParam = sp1(sp, "court");
  const court = courtParam
    ? (db()
        .prepare(`SELECT id, code, branch_id FROM courts WHERE id = ? AND branch_id IN (${branchIds.map(() => "?").join(",")})`)
        .get(courtParam, ...branchIds) as { id: string; code: string; branch_id: string } | undefined)
    : undefined;
  const source = (["web", "counter", "assistant"] as const).find((s) => s === sp1(sp, "source")) ?? null;
  const method = (["cash", "transfer", "card", "gateway", "other"] as const).find((m) => m === sp1(sp, "method")) ?? null;

  const filter: ReportFilter = {
    month,
    organizationId: ctx.organizationId,
    branchIds,
    courtId: court?.id ?? null,
    source,
    method: method as PaymentMethod | null,
  };
  const params: Record<string, string> = {
    month,
    branch: branch?.code ?? "",
    court: court?.id ?? "",
    source: source ?? "",
    method: method ?? "",
  };
  return { ctx, allowed, branch, court, filter, params };
}

export function queryString(params: Record<string, string>, patch: Record<string, string> = {}) {
  const q = new URLSearchParams({ ...params, ...patch });
  for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
  const s = q.toString();
  return s ? `?${s}` : "";
}

import { db, transaction } from "./db";
import { newId } from "./crypto";
import { BookingError } from "./schedule";

export const EXPENSE_CATEGORIES = [
  "rent",
  "staff",
  "electricity",
  "network",
  "ai",
  "marketing",
  "maintenance",
  "repair",
  "transaction_fee",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  rent: "Tiền thuê",
  staff: "Nhân sự",
  electricity: "Điện",
  network: "Mạng",
  ai: "AI / phần mềm",
  marketing: "Marketing",
  maintenance: "Bảo trì chung",
  repair: "Sửa chữa",
  transaction_fee: "Phí giao dịch",
  other: "Khác",
};

export type ExpenseInput = {
  organizationId: string;
  branchId: string | null;
  courtId: string | null;
  category: ExpenseCategory;
  amount: number;
  period: string;
  spentOn: string;
  isEstimate: boolean;
  note?: string | null;
  documentRef?: string | null;
  createdBy: string;
};

export function addExpense(input: ExpenseInput, now: Date = new Date()): string {
  if (!EXPENSE_CATEGORIES.includes(input.category)) throw new BookingError("INVALID_INPUT", "Loại chi phí không hợp lệ.");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new BookingError("INVALID_INPUT", "Số tiền phải là số nguyên dương.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)) throw new BookingError("INVALID_INPUT", "Kỳ phân bổ không hợp lệ.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.spentOn)) throw new BookingError("INVALID_INPUT", "Ngày chứng từ không hợp lệ.");
  if (input.courtId && !input.branchId) throw new BookingError("INVALID_INPUT", "Chi phí của sân phải thuộc một chi nhánh.");
  const nowIso = now.toISOString();
  const id = newId();
  transaction((conn) => {
    conn
      .prepare(
        `INSERT INTO expenses (id, organization_id, branch_id, court_id, category, amount, period, spent_on, is_estimate,
           note, document_ref, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.organizationId,
        input.branchId,
        input.courtId,
        input.category,
        input.amount,
        input.period,
        input.spentOn,
        input.isEstimate ? 1 : 0,
        input.note?.slice(0, 200) || null,
        input.documentRef?.slice(0, 120) || null,
        input.createdBy,
        nowIso,
      );
    conn
      .prepare(
        `INSERT INTO audit_logs (id, user_id, branch_id, action, entity, entity_id, data, created_at)
         VALUES (?, ?, ?, 'expense.create', 'expense', ?, ?, ?)`,
      )
      .run(newId(), input.createdBy, input.branchId, id, JSON.stringify({ amount: input.amount, category: input.category, period: input.period }), nowIso);
  });
  return id;
}

/** Xóa mềm: giữ lại dòng để đối soát, báo cáo bỏ qua. */
export function deleteExpense(id: string, actorUserId: string, reason: string, now: Date = new Date()) {
  const nowIso = now.toISOString();
  transaction((conn) => {
    const row = conn.prepare("SELECT branch_id FROM expenses WHERE id = ? AND deleted_at IS NULL").get(id) as
      | { branch_id: string | null }
      | undefined;
    if (!row) throw new BookingError("NOT_FOUND", "Không tìm thấy khoản chi.");
    conn.prepare("UPDATE expenses SET deleted_at = ?, deleted_by = ? WHERE id = ?").run(nowIso, actorUserId, id);
    conn
      .prepare(
        `INSERT INTO audit_logs (id, user_id, branch_id, action, entity, entity_id, reason, created_at)
         VALUES (?, ?, ?, 'expense.delete', 'expense', ?, ?, ?)`,
      )
      .run(newId(), actorUserId, row.branch_id, id, reason.slice(0, 200) || null, nowIso);
  });
}

export type ExpenseRow = {
  id: string;
  branch_id: string | null;
  branch_code: string | null;
  court_id: string | null;
  court_code: string | null;
  category: ExpenseCategory;
  amount: number;
  period: string;
  spent_on: string;
  is_estimate: number;
  note: string | null;
  document_ref: string | null;
  created_at: string;
};

/** Khoản chi của kỳ. includeChain = kèm khoản chung toàn chuỗi (branch_id NULL). */
export function listExpenses(organizationId: string, period: string, branchIds: string[], includeChain: boolean): ExpenseRow[] {
  const marks = branchIds.map(() => "?").join(",") || "''";
  return db()
    .prepare(
      `SELECT e.id, e.branch_id, b.code AS branch_code, e.court_id, c.code AS court_code, e.category, e.amount, e.period,
              e.spent_on, e.is_estimate, e.note, e.document_ref, e.created_at
       FROM expenses e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN courts c ON c.id = e.court_id
       WHERE e.organization_id = ? AND e.period = ? AND e.deleted_at IS NULL
         AND (e.branch_id IN (${marks}) ${includeChain ? "OR e.branch_id IS NULL" : ""})
       ORDER BY e.spent_on DESC, e.created_at DESC`,
    )
    .all(organizationId, period, ...branchIds) as ExpenseRow[];
}

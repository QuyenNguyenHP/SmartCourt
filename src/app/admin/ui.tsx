"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminActionState } from "./actions";

type Action = (prev: AdminActionState, form: FormData) => Promise<AdminActionState>;

/** Form gọi server action và hiện kết quả ngay dưới nút. */
export function ActionForm({
  action,
  children,
  className = "",
  resetOnOk = false,
  keepValues = false,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  resetOnOk?: boolean;
  /** Giữ nguyên dữ liệu đã nhập sau khi gửi (React mặc định xóa form sau action). */
  keepValues?: boolean;
}) {
  const [state, run, pending] = useActionState<AdminActionState, FormData>(action, {});
  const [formKey, setFormKey] = useState(0);
  const [lastNonce, setLastNonce] = useState<string | undefined>();
  if (resetOnOk && state.ok && state.nonce !== lastNonce) {
    setLastNonce(state.nonce);
    setFormKey((k) => k + 1);
  }
  return (
    <form
      key={formKey}
      action={keepValues ? undefined : run}
      onSubmit={
        keepValues
          ? (e) => {
              e.preventDefault();
              const native = e.nativeEvent as SubmitEvent;
              const data = new FormData(e.currentTarget, native.submitter);
              startTransition(() => run(data));
            }
          : undefined
      }
      className={className}
      data-pending={pending || undefined}
    >
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {state.error && <p className="alert bad mt-2">{state.error}</p>}
      {state.ok && <p className="alert ok mt-2">{state.ok}</p>}
    </form>
  );
}

const METHODS = [
  ["cash", "Tiền mặt"],
  ["transfer", "Chuyển khoản"],
  ["card", "Thẻ"],
] as const;

export function MethodSelect({ name = "method", optional = false }: { name?: string; optional?: boolean }) {
  return (
    <select name={name} required={!optional} defaultValue="" className="field py-1.5 text-sm">
      <option value="" disabled={!optional}>
        {optional ? "Chưa thu (thu sau)" : "Thu bằng…"}
      </option>
      {METHODS.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

/** Xác nhận / hủy một đơn ngay trên danh sách. */
export function BookingActions({
  id,
  canConfirm,
  confirmAction,
  cancelAction,
}: {
  id: string;
  canConfirm: boolean;
  confirmAction: Action;
  cancelAction: Action;
}) {
  const [showCancel, setShowCancel] = useState(false);
  return (
    <div className="space-y-2">
      {canConfirm && (
        <ActionForm action={confirmAction} className="flex gap-2">
          <input type="hidden" name="id" value={id} />
          <MethodSelect />
          <button className="btn primary sm shrink-0">Xác nhận</button>
        </ActionForm>
      )}
      {!showCancel ? (
        <button type="button" onClick={() => setShowCancel(true)} className="btn danger sm">
          Hủy đơn
        </button>
      ) : (
        <ActionForm action={cancelAction} className="flex gap-2">
          <input type="hidden" name="id" value={id} />
          <input name="reason" required placeholder="Lý do hủy" className="field py-1.5 text-sm" />
          <button className="btn danger solid sm shrink-0">Hủy</button>
          <button type="button" onClick={() => setShowCancel(false)} className="btn sm shrink-0">
            Thôi
          </button>
        </ActionForm>
      )}
    </div>
  );
}

/** Tải lại trang định kỳ để dữ liệu luôn mới. */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

/** Bộ lọc: đổi giá trị là chuyển URL ngay. */
export function FilterSelect({
  name,
  value,
  options,
  base,
  params,
  label,
}: {
  name: string;
  value: string;
  options: [string, string][];
  base: string;
  params: Record<string, string>;
  label: string;
}) {
  const router = useRouter();
  return (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      <select
        className="field py-1.5 text-sm"
        value={value}
        onChange={(e) => {
          const q = new URLSearchParams({ ...params, [name]: e.target.value });
          for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
          router.push(`${base}?${q}`);
        }}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

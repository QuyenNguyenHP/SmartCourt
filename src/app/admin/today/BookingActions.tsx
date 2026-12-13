"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { cancelAction, confirmAction, type AdminActionState } from "../actions";

export function BookingActions({ id, canConfirm }: { id: string; canConfirm: boolean }) {
  const [confirmState, confirm, confirming] = useActionState<AdminActionState, FormData>(confirmAction, {});
  const [cancelState, cancel, cancelling] = useActionState<AdminActionState, FormData>(cancelAction, {});
  const [showCancel, setShowCancel] = useState(false);
  const error = confirmState.error ?? cancelState.error;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canConfirm && (
          <form action={confirm}>
            <input type="hidden" name="id" value={id} />
            <button
              disabled={confirming}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {confirming ? "Đang xác nhận…" : "Xác nhận"}
            </button>
          </form>
        )}
        <button
          type="button"
          onClick={() => setShowCancel((v) => !v)}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
        >
          Hủy đơn
        </button>
      </div>
      {showCancel && (
        <form action={cancel} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <input
            name="reason"
            required
            placeholder="Lý do hủy"
            className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
          />
          <button
            disabled={cancelling}
            className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
          >
            Xác nhận hủy
          </button>
        </form>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** Tải lại dashboard mỗi 15 giây. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}

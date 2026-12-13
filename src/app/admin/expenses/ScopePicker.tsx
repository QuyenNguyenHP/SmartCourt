"use client";

import { useState } from "react";

/** Chọn phạm vi khoản chi: toàn chuỗi, chung một chi nhánh, hoặc một sân. */
export function ScopePicker({
  branches,
  courts,
  chain,
}: {
  branches: { id: string; code: string }[];
  courts: { id: string; code: string; branch_id: string }[];
  chain: boolean;
}) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  return (
    <>
      <label>
        <span className="label">Chi nhánh</span>
        <select name="branchId" value={branchId} onChange={(e) => setBranchId(e.target.value)} className="field py-1.5 text-sm">
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code}
            </option>
          ))}
          {chain && <option value="">Toàn chuỗi</option>}
        </select>
      </label>
      <label>
        <span className="label">Sân</span>
        <select name="courtId" key={branchId} disabled={!branchId} className="field py-1.5 text-sm">
          <option value="">Chi phí chung</option>
          {courts
            .filter((c) => c.branch_id === branchId)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}

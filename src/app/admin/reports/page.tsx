import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Báo cáo" };

async function Reports() {
  await requireUser();
  return (
    <>
      <h1 className="text-2xl font-bold">Báo cáo tháng</h1>
      <p className="mt-2 text-zinc-600">
        Công suất, lấp đầy, doanh thu, chi phí và lợi nhuận theo sân sẽ được xây ở mốc M2.
      </p>
    </>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<p className="text-zinc-500">Đang tải…</p>}>
      <Reports />
    </Suspense>
  );
}

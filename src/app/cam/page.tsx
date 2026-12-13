import { Suspense } from "react";
import type { Metadata } from "next";
import { PublicShell } from "@/components/brand";
import { openCodeAction } from "./actions";

export const metadata: Metadata = { title: "Điều khiển camera", robots: { index: false, follow: false } };

const ERRORS: Record<string, string> = {
  invalid: "Mã không đúng. Kiểm tra lại mã trên vé.",
  locked: "Nhập sai quá nhiều lần. Thử lại sau 10 phút.",
};

async function CodeForm({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const e = typeof sp.e === "string" ? ERRORS[sp.e] : undefined;
  return (
    <form action={openCodeAction} className="panel accent rise space-y-4 p-6">
      <div>
        <p className="tag">🎥 Camera sân</p>
        <h1 className="mt-1 text-2xl font-bold">Nhập mã camera</h1>
        <p className="mt-1 text-sm text-dq-mut">Mã có trên vé đặt sân, chỉ dùng được trong giờ chơi đã đặt.</p>
      </div>
      <label className="block">
        <span className="label">Mã camera</span>
        <input
          name="code"
          required
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX"
          maxLength={12}
          className="field text-center font-mono text-2xl tracking-[0.3em] uppercase"
        />
      </label>
      {e && (
        <p role="alert" className="alert bad">
          {e}
        </p>
      )}
      <button className="btn primary lg w-full">Mở bảng điều khiển</button>
    </form>
  );
}

export default function CamPage(props: PageProps<"/cam">) {
  return (
    <PublicShell>
      <div className="mx-auto max-w-md">
        <Suspense fallback={<p className="text-center text-xs text-dq-mut">Đang tải …</p>}>
          <CodeForm searchParams={props.searchParams} />
        </Suspense>
      </div>
    </PublicShell>
  );
}

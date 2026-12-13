import Link from "next/link";
import { connection } from "next/server";
import { headers } from "next/headers";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PublicShell } from "@/components/brand";
import { MediaList } from "@/components/MediaList";
import { codeAttemptsLeft, currentRecording, formatCode, listMedia, lookupCode, normalizeCode, recordFailedCode } from "@/lib/camera";
import { formatDateVi, utcToLocal } from "@/lib/time";
import { AutoRefresh, Countdown, Elapsed } from "../../booking/[id]/Live";
import { consentAction, photoAction, startAction, stopAction } from "../actions";

export const metadata: Metadata = { title: "Điều khiển camera", robots: { index: false, follow: false } };

const hm = (iso: string) => utcToLocal(iso, "Asia/Ho_Chi_Minh");

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="panel p-6">
      <p className="tag">🎥 Camera sân</p>
      <h1 className="mt-1 text-xl font-bold">{title}</h1>
      <div className="mt-2 text-sm text-dq-mut">{children}</div>
      <Link href="/cam" className="btn mt-4">
        Nhập mã khác
      </Link>
    </div>
  );
}

async function Control({ params, searchParams }: PageProps<"/cam/[code]">) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const raw = normalizeCode(decodeURIComponent(code));
  const h = await headers();
  const key = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
  if (codeAttemptsLeft(key) <= 0) return <Notice title="Tạm khóa">Nhập sai quá nhiều lần. Thử lại sau 10 phút.</Notice>;

  const r = lookupCode(raw);
  if (!r.ok) {
    if (r.reason === "invalid") {
      recordFailedCode(key);
      return <Notice title="Mã không đúng">Kiểm tra lại mã camera trên vé đặt sân.</Notice>;
    }
    const b = r.booking!;
    if (r.reason === "not_yet") {
      const s = hm(b.starts_at);
      return (
        <Notice title={`Sân ${b.court_code} · chưa tới giờ`}>
          <AutoRefresh seconds={30} />
          Mã có hiệu lực từ <b className="font-mono text-dq-txt">{s.time}</b> đến <b className="font-mono text-dq-txt">{hm(b.ends_at).time}</b>{" "}
          ngày {formatDateVi(s.date)}.
        </Notice>
      );
    }
    return <Notice title="Đã hết giờ chơi">Mã camera đã hết hiệu lực. Video và ảnh tải trên trang vé đặt sân trong 48 giờ.</Notice>;
  }

  const b = r.booking;
  const rec = currentRecording(b.id);
  const items = listMedia(b.id);
  const msg = typeof sp.m === "string" ? sp.m : null;
  const err = typeof sp.e === "string" ? sp.e : null;
  const hidden = <input type="hidden" name="code" value={raw} />;

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={rec ? 15 : 60} />
      <section className="panel accent rise p-0">
        <header className="flex items-center justify-between gap-3 border-b border-dq-line px-5 py-4">
          <div>
            <p className="tag">🎥 Camera · {b.branch_name}</p>
            <p className="mt-0.5 font-mono text-lg font-semibold">
              Sân {b.court_code} · {hm(b.starts_at).time}–{hm(b.ends_at).time}
            </p>
          </div>
          <div className="text-right">
            <p className="tag mut">Còn lại</p>
            <p className="font-mono text-xl font-semibold text-dq-cyan">
              <Countdown until={b.ends_at} />
            </p>
          </div>
        </header>

        <div className="space-y-4 px-5 py-5">
          {msg && <p className="alert ok">{msg}</p>}
          {err && (
            <p role="alert" className="alert bad">
              {err}
            </p>
          )}

          {!b.recording_consent ? (
            <form action={consentAction} className="space-y-3">
              {hidden}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" required className="mt-0.5 accent-dq-cyan" />
                <span>Tôi đồng ý được ghi hình trên sân này. Video, ảnh chỉ người đặt sân tải được và tự xóa sau 48 giờ.</span>
              </label>
              <button className="btn primary w-full">Bật camera</button>
            </form>
          ) : (
            <>
              <div
                className={`rounded-xl border p-4 text-center ${
                  rec ? "border-dq-bad/60 bg-dq-bad/5 shadow-[0_0_24px_rgba(255,93,108,0.2)]" : "border-dq-line bg-dq-bg/30"
                }`}
              >
                {rec ? (
                  <>
                    <p className="flex items-center justify-center gap-2 font-mono text-sm font-semibold text-dq-bad">
                      <span className="dot bad pulse" /> ĐANG GHI
                    </p>
                    <p className="mt-1 font-mono text-4xl font-semibold">
                      <Elapsed since={rec.started_at} />
                    </p>
                    <p className="mt-1 text-xs text-dq-mut">Tự dừng lúc {hm(b.ends_at).time} nếu bạn không bấm dừng.</p>
                  </>
                ) : (
                  <>
                    <p className="font-mono text-sm text-dq-mut">CAMERA SẴN SÀNG</p>
                    <p className="mt-1 text-xs text-dq-mut">Camera chỉ ghi khi bạn bấm. Ghi, dừng bao nhiêu lần cũng được.</p>
                  </>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {rec ? (
                  <form action={stopAction}>
                    {hidden}
                    <button className="btn danger solid lg w-full">■ Dừng ghi</button>
                  </form>
                ) : (
                  <form action={startAction}>
                    {hidden}
                    <button className="btn primary lg w-full">● Bắt đầu ghi</button>
                  </form>
                )}
                <form action={photoAction}>
                  {hidden}
                  <button className="btn lg w-full">📷 Chụp ảnh</button>
                </form>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <p className="tag mb-3">Video và ảnh của lượt chơi</p>
        <MediaList items={items} auth={`c=${raw}`} />
      </section>
      <p className="text-center text-xs text-dq-mut">
        Mã <span className="font-mono">{formatCode(raw)}</span> · Hết giờ chơi, mã hết hiệu lực; tải lại video, ảnh trên trang vé.
      </p>
    </div>
  );
}

export default function CamControlPage(props: PageProps<"/cam/[code]">) {
  return (
    <PublicShell>
      <div className="mx-auto max-w-md">
        <Suspense fallback={<p className="text-center text-xs text-dq-mut">Đang tải …</p>}>
          <Control {...props} />
        </Suspense>
      </div>
    </PublicShell>
  );
}

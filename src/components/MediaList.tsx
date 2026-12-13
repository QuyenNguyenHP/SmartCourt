import { utcToLocal, formatDateVi } from "@/lib/time";
import type { MediaRow } from "@/lib/camera";

const hm = (iso: string) => utcToLocal(iso, "Asia/Ho_Chi_Minh").time;
const mb = (n: number | null) => `${((n ?? 0) / 1024 / 1024).toFixed(1)} MB`;
const dur = (s: number | null) => {
  const v = s ?? 0;
  return v >= 60 ? `${Math.floor(v / 60)} phút ${v % 60 ? `${v % 60} giây` : ""}`.trim() : `${v} giây`;
};

/** Danh sách video / ảnh của một lượt chơi. `auth` là "t=<mã vé>" hoặc "c=<mã camera>". */
export function MediaList({ items, auth }: { items: MediaRow[]; auth: string }) {
  if (items.length === 0) return <p className="text-sm text-dq-mut">Chưa có video hay ảnh nào.</p>;
  const expires = items[0].expires_at;
  const exp = utcToLocal(expires, "Asia/Ho_Chi_Minh");
  const photos = items.filter((m) => m.kind === "photo" && m.status === "READY");
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5">
        {items
          .filter((m) => m.kind === "video")
          .map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dq-line px-3 py-2 text-sm">
              <span>
                🎬 <span className="font-mono">{hm(m.started_at)}</span>
                {m.ended_at ? <span className="font-mono text-dq-mut">–{hm(m.ended_at)}</span> : null}
                {m.status === "READY" ? (
                  <span className="ml-2 text-xs text-dq-mut">
                    {dur(m.duration_s)} · {mb(m.size_bytes)}
                    {m.driver === "mock" ? " · video mẫu" : ""}
                  </span>
                ) : null}
              </span>
              {m.status === "READY" ? (
                <a href={`/api/media/${m.id}?${auth}&dl=1`} className="btn sm primary" download>
                  ⬇ Tải video
                </a>
              ) : m.status === "RECORDING" ? (
                <span className="chip bad">● Đang ghi</span>
              ) : m.status === "PROCESSING" ? (
                <span className="chip warn">Đang lưu…</span>
              ) : (
                <span className="chip bad">Lỗi</span>
              )}
            </li>
          ))}
      </ul>
      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((m) => (
            <a key={m.id} href={`/api/media/${m.id}?${auth}&dl=1`} download title={`Ảnh lúc ${hm(m.started_at)} · bấm để tải`} className="group relative block overflow-hidden rounded-lg border border-dq-line">
              {/* eslint-disable-next-line @next/next/no-img-element -- ảnh riêng tư, không qua bộ tối ưu ảnh */}
              <img src={`/api/media/${m.id}?${auth}`} alt={`Ảnh chụp lúc ${hm(m.started_at)}`} className="aspect-video w-full object-cover" loading="lazy" />
              <span className="absolute inset-x-0 bottom-0 bg-dq-bg/80 px-1.5 py-0.5 font-mono text-[11px]">📷 {hm(m.started_at)} ⬇</span>
            </a>
          ))}
        </div>
      )}
      <p className="text-xs text-dq-warn">
        Tải về trước {exp.time} {formatDateVi(exp.date)}, sau đó video và ảnh tự xóa.
      </p>
    </div>
  );
}

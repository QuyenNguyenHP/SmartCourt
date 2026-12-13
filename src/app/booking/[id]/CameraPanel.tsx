import Link from "next/link";
import { MediaList } from "@/components/MediaList";
import { issueCameraCode, listMedia } from "@/lib/camera";
import { formatDateVi, utcToLocal } from "@/lib/time";
import { CopyButton } from "./Live";

const hm = (iso: string) => utcToLocal(iso, "Asia/Ho_Chi_Minh");

/** Khối camera trên vé của sân có camera: mã điều khiển, thời gian hiệu lực, video và ảnh. */
export function CameraPanel({ bookingId, token, startsAt, endsAt }: { bookingId: string; token: string; startsAt: string; endsAt: string }) {
  const code = issueCameraCode(bookingId);
  if (!code) return null;
  const nowIso = new Date().toISOString();
  const live = nowIso >= startsAt && nowIso < endsAt;
  const ended = nowIso >= endsAt;
  const items = listMedia(bookingId);
  const s = hm(startsAt);

  return (
    <section className="mx-5 mb-5 space-y-3 rounded-xl border border-dq-cyan/40 bg-dq-cyan/5 p-4">
      <p className="tag">🎥 Camera sân</p>
      {!ended && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-dq-mut">Mã điều khiển camera</p>
              <p className="font-mono text-3xl font-semibold tracking-[0.15em] text-dq-cyan glow-text">{code}</p>
            </div>
            <CopyButton text={code} label="Chép mã" />
          </div>
          <p className="text-sm text-dq-mut">
            Dùng được từ <b className="font-mono text-dq-txt">{s.time}</b> đến <b className="font-mono text-dq-txt">{hm(endsAt).time}</b> ngày{" "}
            {formatDateVi(s.date)}. Camera không tự ghi: bạn tự bấm bắt đầu ghi, dừng ghi, chụp ảnh. Người cùng chơi cũng dùng được mã này.
          </p>
          {live ? (
            <Link href={`/cam/${code.replace("-", "")}`} className="btn primary w-full sm:w-auto">
              Mở bảng điều khiển camera →
            </Link>
          ) : (
            <p className="text-xs text-dq-mut">Tới giờ chơi, mở trang /cam trên điện thoại và nhập mã (hoặc mở lại vé này).</p>
          )}
        </>
      )}
      {(items.length > 0 || ended) && (
        <div className={ended ? "" : "border-t border-dq-line pt-3"}>
          <MediaList items={items} auth={`t=${token}`} />
        </div>
      )}
    </section>
  );
}

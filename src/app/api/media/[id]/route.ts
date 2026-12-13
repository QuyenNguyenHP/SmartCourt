import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { getBooking, verifyBookingToken } from "@/lib/booking";
import { countDownload, downloadable, lookupCode } from "@/lib/camera";
import { db } from "@/lib/db";

/**
 * Tải video / ảnh của khách. Cần liên kết riêng của vé (t=) hoặc mã camera còn hiệu lực (c=).
 * Thêm dl=1 để tải về; ảnh không có dl thì hiện ngay trên trang.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/media/[id]">) {
  const { id } = await ctx.params;
  const q = new URL(req.url).searchParams;
  // Cùng một phản hồi cho mọi trường hợp không được phép, tránh dò mã.
  const notFound = () => new Response("Không có tệp hoặc liên kết đã hết hạn.", { status: 404, headers: { "Cache-Control": "no-store" } });

  const owner = db().prepare("SELECT booking_id FROM camera_media WHERE id = ?").get(id) as { booking_id: string } | undefined;
  if (!owner) return notFound();
  const t = q.get("t");
  const c = q.get("c");
  const allowed = t
    ? verifyBookingToken(owner.booking_id, t)
    : c
      ? (() => {
          const r = lookupCode(c);
          return r.ok && r.booking.id === owner.booking_id;
        })()
      : false;
  if (!allowed) return notFound();

  const found = downloadable(id, owner.booking_id);
  const booking = getBooking(owner.booking_id);
  if (!found || !booking) return notFound();
  const isVideo = found.row.kind === "video";
  const download = q.get("dl") === "1" || isVideo;
  if (download) countDownload(id);
  const name = `SmartCourt-${found.row.storage_key}`;
  return new Response(Readable.toWeb(createReadStream(found.file)) as ReadableStream, {
    headers: {
      "Content-Type": isVideo ? "video/mp4" : "image/jpeg",
      "Content-Length": String(found.row.size_bytes ?? ""),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

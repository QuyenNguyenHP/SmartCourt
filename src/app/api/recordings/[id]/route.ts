import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { verifyBookingToken, getBooking } from "@/lib/booking";
import { countDownload, downloadableFile } from "@/lib/recording";

/**
 * Tải video trận đấu. Cần đúng liên kết riêng của đơn (mã t), còn trong hạn 48 giờ.
 * GET /api/recordings/<bookingId>?t=<token>
 */
export async function GET(req: Request, ctx: RouteContext<"/api/recordings/[id]">) {
  const { id } = await ctx.params;
  const token = new URL(req.url).searchParams.get("t");
  // Cùng một phản hồi cho sai liên kết / không có video / hết hạn, tránh dò mã đơn.
  const notFound = () => new Response("Không có video hoặc liên kết đã hết hạn.", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!verifyBookingToken(id, token)) return notFound();
  const found = downloadableFile(id);
  const booking = getBooking(id);
  if (!found || !booking) return notFound();
  countDownload(found.row.id);
  const name = `SmartCourt-${booking.code}-${booking.court_code}.mp4`;
  const body = Readable.toWeb(createReadStream(found.file)) as ReadableStream;
  return new Response(body, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(found.row.size_bytes ?? ""),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

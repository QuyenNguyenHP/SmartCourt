import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CourtArt, PublicShell } from "@/components/brand";
import { getPublicBranch } from "@/lib/queries";
import { WEEKDAY_LABEL } from "@/lib/time";

const vnd = (n: number) => n.toLocaleString("vi-VN");

async function Branch({ params }: { params: Promise<{ branch: string }> }) {
  const { branch: slug } = await params;
  const data = await getPublicBranch(slug);
  if (!data) notFound();
  const { branch, courts, hours, prices } = data;
  const sameHours = hours.every((h) => h.open_time === hours[0]?.open_time && h.close_time === hours[0]?.close_time);
  const general = prices.filter((p) => p.court_id === null && p.weekday === null);

  return (
    <>
      <section className="grid items-center gap-6 md:grid-cols-[1.4fr_1fr]">
        <div className="rise">
          <Link href="/" className="text-sm text-dq-mut hover:text-dq-cyan">
            ← Trang chủ
          </Link>
          <p className="tag mt-4">Pickleball</p>
          <h1 className="mt-1 text-4xl font-extrabold tracking-tight italic sm:text-5xl">{branch.name}</h1>
          <p className="mt-2 text-dq-mut">{branch.address}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href={`/${branch.slug}/book`} className="btn primary lg">
              Đặt sân
            </Link>
            <Link href={`/${branch.slug}/chat`} className="btn lg">Chat đặt sân</Link>
            {branch.map_url && (
              <a href={branch.map_url} target="_blank" rel="noreferrer" className="btn lg">
                Chỉ đường
              </a>
            )}
            {branch.hotline && (
              <a href={`tel:${branch.hotline}`} className="btn lg">
                Gọi {branch.hotline}
              </a>
            )}
          </div>
        </div>
        <div className="panel hidden overflow-hidden p-0 md:block">
          {/* Khung ảnh: thay bằng ảnh thật của chi nhánh */}
          <div className="relative flex h-56 items-center justify-center bg-dq-bg/40">
            <CourtArt className="h-48 rotate-90" />
            <span className="chip absolute right-3 bottom-3">Ảnh sân · cập nhật sau</span>
          </div>
        </div>
      </section>

      <section className="mt-8 grid gap-4 md:grid-cols-3">
        <div className="panel">
          <p className="tag">Giờ mở cửa</p>
          {sameHours && hours[0] ? (
            <>
              <p className="big mt-1">
                {hours[0].open_time}
                <small>–</small>
                {hours[0].close_time}
              </p>
              <p className="text-xs text-dq-mut">Tất cả các ngày</p>
            </>
          ) : (
            hours.map((h) => (
              <div key={h.weekday} className="row">
                {WEEKDAY_LABEL[h.weekday]}
                <b>
                  {h.open_time}–{h.close_time}
                </b>
              </div>
            ))
          )}
        </div>

        <div className="panel">
          <p className="tag">Bảng giá</p>
          <div className="mt-1">
            {general.map((p) => (
              <div key={p.start_time} className="row">
                <span className="font-mono">
                  {p.start_time}–{p.end_time}
                </span>
                <b>
                  {vnd(p.price_per_hour)}
                  <small>đ/giờ</small>
                </b>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-dq-mut">Giá tính theo từng khung 30 phút.</p>
        </div>

        <div className="panel">
          <p className="tag">Thông tin sân</p>
          <div className="mt-1">
            <div className="row">
              Số sân <b>{courts.length}</b>
            </div>
            <div className="row">
              Thuê tối thiểu
              <b>
                {branch.min_booking_minutes}
                <small>phút</small>
              </b>
            </div>
            <div className="row">
              Bước đặt
              <b>
                {branch.slot_minutes}
                <small>phút</small>
              </b>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {courts.map((c) => (
              <span key={c.id} className="chip cyan">
                {c.code}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="panel mt-4">
        <p className="tag">Chính sách</p>
        <ul className="mt-2 grid gap-2 text-sm text-dq-mut sm:grid-cols-3">
          <li>
            <b className="text-dq-txt">Giữ chỗ 10 phút.</b> Quá hạn chưa xác nhận, sân mở lại cho người khác.
          </li>
          <li>
            <b className="text-dq-txt">Đổi giờ miễn phí</b> trước khi đơn được xác nhận.
          </li>
          <li>
            <b className="text-dq-txt">Mưa, hủy, hoàn tiền:</b> chi nhánh sẽ cập nhật.
          </li>
        </ul>
      </section>
    </>
  );
}

export default function BranchPage(props: PageProps<"/[branch]">) {
  return (
    <PublicShell wide>
      <Suspense fallback={<p className="text-center text-xs text-dq-mut">Đang tải …</p>}>
        <Branch params={props.params} />
      </Suspense>
    </PublicShell>
  );
}

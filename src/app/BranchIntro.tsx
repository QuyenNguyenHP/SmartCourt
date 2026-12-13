import Link from "next/link";
import { CourtArt } from "@/components/brand";
import { branchProfile, listPhotos } from "@/lib/branchProfile";
import { db } from "@/lib/db";
import { branchDetails, getPublicBranches } from "@/lib/queries";
import { WEEKDAY_LABEL } from "@/lib/time";
import { Gallery } from "./Gallery";

const DEFAULT_AMENITIES = ["Mặt sân tiêu chuẩn thi đấu", "Đèn chiếu sáng buổi tối", "Đặt sân và thanh toán online"];

function Placeholder() {
  return (
    <div className="relative grid h-full min-h-[280px] grid-cols-3 gap-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center justify-center overflow-hidden rounded-[10px] border border-dq-line bg-dq-bg/40">
          <CourtArt className={`h-56 ${i === 1 ? "opacity-90" : "opacity-50"}`} />
        </div>
      ))}
      <span className="chip absolute right-3 bottom-3">Ảnh sân · cập nhật sau</span>
    </div>
  );
}

function Hours({ hours }: { hours: { weekday: number; open_time: string; close_time: string }[] }) {
  if (hours.length === 0) return <b>Chưa cập nhật</b>;
  const same = hours.every((h) => h.open_time === hours[0].open_time && h.close_time === hours[0].close_time);
  if (same)
    return (
      <b>
        {hours[0].open_time}–{hours[0].close_time}
        <small>{hours.length === 7 ? "hằng ngày" : `${hours.length} ngày/tuần`}</small>
      </b>
    );
  return (
    <span className="grid text-right">
      {hours.map((h) => (
        <b key={h.weekday} className="text-[13px]">
          <small className="mr-1">{WEEKDAY_LABEL[h.weekday]}</small>
          {h.open_time}–{h.close_time}
        </b>
      ))}
    </span>
  );
}

/** Phần giới thiệu các chi nhánh ở cuối trang chủ. */
export async function BranchIntro() {
  const branches = await getPublicBranches();
  if (branches.length === 0) return null;

  return (
    <section className="mt-16 mb-6" id="gioi-thieu">
      <p className="tag">Giới thiệu sân</p>
      <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">
        {branches.length > 1 ? "Hệ thống sân SmartCourt" : "Ghé sân SmartCourt"}
      </h2>

      <div className="mt-5 grid gap-8">
        {branches.map((b) => {
          const profile = branchProfile(b.id)!;
          const photos = listPhotos(b.id);
          const { hours } = branchDetails(b.id, b.timezone);
          const cams = (
            db().prepare("SELECT COUNT(*) AS n FROM courts WHERE branch_id = ? AND closed_on IS NULL AND has_camera = 1").get(b.id) as { n: number }
          ).n;
          const address = profile.address && !profile.address.includes("cập nhật sau") ? profile.address : null;
          const mapHref =
            profile.map_url ?? (address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null);
          const amenities = profile.amenities.length > 0 ? profile.amenities : DEFAULT_AMENITIES;

          return (
            <article key={b.id} className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
              <div className="panel overflow-hidden p-2">
                {photos.length > 0 ? <Gallery photos={photos} name={b.name} /> : <Placeholder />}
              </div>

              <div className="panel flex flex-col">
                <p className="tag">Chi nhánh {b.code}</p>
                <h3 className="mt-1 text-2xl font-extrabold tracking-tight italic">{b.name}</h3>
                <p className="mt-2 text-[15px] leading-relaxed whitespace-pre-line text-dq-mut">
                  {profile.description ??
                    `${b.court_count} sân pickleball sẵn sàng cho mọi trình độ. Xem lịch trống và đặt sân online chỉ trong vài bước.`}
                </p>

                <div className="mt-4">
                  <div className="row items-start gap-4">
                    <span className="shrink-0">Địa chỉ</span> <b className="text-right font-sans text-[14px]">{address ?? "Đang cập nhật"}</b>
                  </div>
                  {profile.hotline && (
                    <div className="row">
                      Hotline
                      <b>
                        <a href={`tel:${profile.hotline.replace(/[^0-9+]/g, "")}`} className="hover:text-dq-cyan">
                          {profile.hotline}
                        </a>
                      </b>
                    </div>
                  )}
                  <div className="row items-start gap-4">
                    <span className="shrink-0">Giờ mở cửa</span> <Hours hours={hours} />
                  </div>
                  <div className="row">
                    Số sân
                    <b>
                      {b.court_count}
                      {cams > 0 && <small>· {cams} sân có camera</small>}
                    </b>
                  </div>
                </div>

                <p className="tag mt-4">Tiện ích</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {amenities.map((a) => (
                    <li key={a} className="chip">
                      {a}
                    </li>
                  ))}
                  {cams > 0 && <li className="chip cyan">🎥 Quay video trận đấu</li>}
                </ul>

                <div className="mt-auto flex flex-wrap gap-2 pt-5">
                  <Link href={`/${b.slug}/book`} className="btn primary">
                    Đặt sân tại đây
                  </Link>
                  {mapHref && (
                    <a href={mapHref} target="_blank" rel="noreferrer" className="btn">
                      Chỉ đường
                    </a>
                  )}
                  <Link href={`/${b.slug}`} className="btn">
                    Bảng giá
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

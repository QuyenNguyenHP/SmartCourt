import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, branchesWith, CAN, pickBranch, sp1, vnd } from "@/lib/admin";
import { db } from "@/lib/db";
import { activeCameraDriver } from "@/lib/camera";
import { branchProfile, listPhotos, MAX_PHOTOS } from "@/lib/branchProfile";
import { branchInfoAction, branchPhotoEditAction, branchPhotoUploadAction, courtCameraAction } from "../actions";
import { ActionForm } from "../ui";

export const metadata: Metadata = { title: "Sân & giới thiệu" };

async function Courts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await adminContext();
  const allowed = branchesWith(ctx, CAN.courts);
  if (allowed.length === 0) return <p className="alert warn">Chỉ chủ chuỗi và quản lý chi nhánh cấu hình được sân.</p>;
  const branch = pickBranch(ctx, sp1(sp, "branch"), CAN.courts);
  const courts = (
    db()
      .prepare(
        "SELECT id, code, name, has_camera, camera_fee_per_hour, camera_entity FROM courts WHERE branch_id = ? AND closed_on IS NULL ORDER BY sort_order, code",
      )
      .all(branch.id) as { id: string; code: string; name: string; has_camera: number; camera_fee_per_hour: number; camera_entity: string | null }[]
  ).map((c) => ({ ...c }));
  const cams = courts.filter((c) => c.has_camera).length;
  const profile = branchProfile(branch.id)!;
  const photos = listPhotos(branch.id);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Cấu hình · Chi nhánh {branch.code}</p>
          <h1 className="mt-1 text-2xl font-bold">Sân, camera & giới thiệu</h1>
        </div>
        {allowed.length > 1 && (
          <div className="flex gap-2">
            {allowed.map((b) => (
              <Link key={b.id} href={`/admin/courts?branch=${b.code}`} className={`btn sm ${b.id === branch.id ? "on" : ""}`}>
                {b.code}
              </Link>
            ))}
          </div>
        )}
      </div>

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="panel">
          <p className="tag">Sân hoạt động</p>
          <p className="big">{courts.length}</p>
        </div>
        <div className="panel">
          <p className="tag">Sân có camera</p>
          <p className="big text-dq-cyan">{cams}</p>
        </div>
        <div className="panel col-span-2 md:col-span-1">
          <p className="tag">Lưu video</p>
          <p className="big">
            48<small>giờ</small>
          </p>
          <p className="mt-1 text-xs text-dq-mut">Sau đó tự xóa</p>
        </div>
      </section>

      <section className="mt-4 grid gap-3 md:grid-cols-2">
        {courts.map((c) => (
          <div key={c.id} className={`panel ${c.has_camera ? "accent" : ""}`}>
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2">
                <span className="font-mono text-lg font-semibold">{c.code}</span>
                <span className="text-sm text-dq-mut">{c.name}</span>
              </p>
              {c.has_camera ? <span className="chip cyan">🎥 +{vnd(c.camera_fee_per_hour)}đ/giờ</span> : <span className="chip">Không camera</span>}
            </div>
            <ActionForm action={courtCameraAction} className="mt-3 grid grid-cols-2 gap-2" keepValues>
              <input type="hidden" name="courtId" value={c.id} />
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name="hasCamera" defaultChecked={!!c.has_camera} className="accent-dq-cyan" /> Sân có camera ghi hình
              </label>
              <label>
                <span className="label">Phụ phí (đ/giờ)</span>
                <input name="fee" inputMode="numeric" defaultValue={c.camera_fee_per_hour || ""} placeholder="50000" className="field py-1.5 font-mono text-sm" />
              </label>
              <label>
                <span className="label">Camera trong Home Assistant</span>
                <input name="entity" defaultValue={c.camera_entity ?? ""} placeholder="camera.san_a01" className="field py-1.5 font-mono text-sm" />
              </label>
              <button className="btn sm primary col-span-2">Lưu</button>
            </ActionForm>
          </div>
        ))}
      </section>
      <p className="mt-3 text-xs text-dq-mut">
        Phụ phí cộng vào giá từng giờ của sân và hiện cho khách khi chọn sân. Đơn đã đặt giữ nguyên giá cũ. Máy ghi:{" "}
        {activeCameraDriver().name === "homeassistant" ? "Home Assistant" : "giả lập (chưa cấu hình HA_URL, HA_TOKEN)"}.
      </p>

      <section className="mt-8" id="gioi-thieu">
        <p className="tag">Trang chủ</p>
        <h2 className="mt-1 text-xl font-bold">Giới thiệu chi nhánh</h2>
        <p className="mt-1 text-sm text-dq-mut">
          Hiện ở cuối trang chủ{" "}
          <Link href="/#gioi-thieu" className="text-dq-cyan hover:underline">
            (xem)
          </Link>
          . Chi nhánh phải đang mở bán công khai.
        </p>
        <div className="mt-3 grid gap-3 lg:grid-cols-[1.2fr_1fr]">
          <ActionForm action={branchInfoAction} className="panel grid gap-2 sm:grid-cols-2" keepValues>
            <input type="hidden" name="branchId" value={branch.id} />
            <label className="sm:col-span-2">
              <span className="label">Địa chỉ</span>
              <input name="address" defaultValue={profile.address ?? ""} maxLength={200} placeholder="123 Đường ABC, Phường X, TP. Y" className="field" />
            </label>
            <label>
              <span className="label">Hotline</span>
              <input name="hotline" defaultValue={profile.hotline ?? ""} maxLength={20} placeholder="0900 000 000" className="field font-mono" />
            </label>
            <label>
              <span className="label">Liên kết Google Maps</span>
              <input name="mapUrl" defaultValue={profile.map_url ?? ""} maxLength={500} placeholder="https://maps.app.goo.gl/…" className="field" />
            </label>
            <label className="sm:col-span-2">
              <span className="label">Giới thiệu</span>
              <textarea name="description" defaultValue={profile.description ?? ""} maxLength={1500} rows={4} placeholder="Sân trong nhà, mặt sân tiêu chuẩn thi đấu, đèn LED chống chói…" className="field" />
            </label>
            <label className="sm:col-span-2">
              <span className="label">Tiện ích (mỗi dòng một mục)</span>
              <textarea name="amenities" defaultValue={profile.amenities.join("\n")} maxLength={800} rows={4} placeholder={"Bãi giữ xe miễn phí\nCho thuê vợt, bóng\nNước uống, phòng thay đồ"} className="field" />
            </label>
            <button className="btn primary sm:col-span-2">Lưu giới thiệu</button>
          </ActionForm>

          <div className="panel">
            <div className="flex items-center justify-between">
              <p className="tag">Ảnh sân</p>
              <span className="font-mono text-xs text-dq-mut">
                {photos.length}/{MAX_PHOTOS}
              </span>
            </div>
            <ActionForm action={branchPhotoUploadAction} className="mt-2 grid gap-2" resetOnOk>
              <input type="hidden" name="branchId" value={branch.id} />
              <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required className="field py-1.5 text-sm" />
              <input name="caption" maxLength={120} placeholder="Chú thích (không bắt buộc)" className="field py-1.5 text-sm" />
              <button className="btn sm primary">Tải ảnh lên</button>
              <p className="text-xs text-dq-mut">JPG, PNG hoặc WebP, tối đa 5 MB mỗi ảnh, 5 ảnh mỗi lần. Ảnh đầu tiên là ảnh lớn trên trang chủ.</p>
            </ActionForm>
            <ul className="mt-3 grid gap-2">
              {photos.map((p, i) => (
                <li key={p.id}>
                  <ActionForm action={branchPhotoEditAction} className="flex items-center gap-2" keepValues>
                    <input type="hidden" name="photoId" value={p.id} />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/branch-photos/${p.id}`} alt="" className="h-12 w-16 shrink-0 rounded-md border border-dq-line object-cover" />
                    <input name="caption" defaultValue={p.caption ?? ""} maxLength={120} placeholder="Chú thích" className="field min-w-0 flex-1 py-1 text-sm" />
                    <button name="op" value="save" className="btn sm" title="Lưu chú thích">Lưu</button>
                    <button name="op" value="up" className="btn sm" disabled={i === 0} title="Đưa lên" aria-label="Đưa lên">↑</button>
                    <button name="op" value="down" className="btn sm" disabled={i === photos.length - 1} title="Đưa xuống" aria-label="Đưa xuống">↓</button>
                    <button name="op" value="delete" className="btn sm text-dq-bad" title="Xóa ảnh" aria-label="Xóa ảnh">✕</button>
                  </ActionForm>
                </li>
              ))}
              {photos.length === 0 && <li className="text-sm text-dq-mut">Chưa có ảnh. Trang chủ đang dùng hình minh họa.</li>}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}

export default function CourtsPage(props: PageProps<"/admin/courts">) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-xs text-dq-mut">Đang tải …</p>}>
      <Courts searchParams={props.searchParams} />
    </Suspense>
  );
}

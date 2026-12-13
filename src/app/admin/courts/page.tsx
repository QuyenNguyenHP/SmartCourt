import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { adminContext, branchesWith, CAN, pickBranch, sp1, vnd } from "@/lib/admin";
import { db } from "@/lib/db";
import { activeCameraDriver } from "@/lib/camera";
import { courtCameraAction } from "../actions";
import { ActionForm } from "../ui";

export const metadata: Metadata = { title: "Sân & camera" };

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

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tag">Cấu hình · Chi nhánh {branch.code}</p>
          <h1 className="mt-1 text-2xl font-bold">Sân & camera</h1>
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

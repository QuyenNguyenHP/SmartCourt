import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db, DB_PATH } from "./db";
import { newId } from "./crypto";
import { BookingError } from "./schedule";

export const PHOTO_DIR = process.env.SMARTCOURT_PHOTO_DIR ?? path.join(path.dirname(DB_PATH), "branch-photos");
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS = 24;

export type BranchPhoto = { id: string; caption: string | null; sort_order: number };
export type BranchProfile = {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  hotline: string | null;
  map_url: string | null;
  description: string | null;
  amenities: string[];
};

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
type Mime = keyof typeof EXT;

/** Nhận dạng ảnh theo byte đầu tệp, không tin phần mở rộng hay Content-Type trình duyệt gửi. */
export function sniffImage(buf: Uint8Array): Mime | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (
    buf.length > 12 &&
    String.fromCharCode(...buf.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...buf.subarray(8, 12)) === "WEBP"
  )
    return "image/webp";
  return null;
}

export function branchProfile(branchId: string): BranchProfile | null {
  const row = db()
    .prepare("SELECT id, slug, name, address, hotline, map_url, description, amenities FROM branches WHERE id = ?")
    .get(branchId) as (Omit<BranchProfile, "amenities"> & { amenities: string | null }) | undefined;
  if (!row) return null;
  return {
    ...row,
    amenities: (row.amenities ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
  };
}

export function listPhotos(branchId: string): BranchPhoto[] {
  return (
    db()
      .prepare("SELECT id, caption, sort_order FROM branch_photos WHERE branch_id = ? ORDER BY sort_order, created_at")
      .all(branchId) as BranchPhoto[]
  ).map((p) => ({ ...p }));
}

export function saveBranchInfo(
  branchId: string,
  info: { address: string; hotline: string; mapUrl: string; description: string; amenities: string },
) {
  const clean = (s: string, max: number, label: string) => {
    const v = s.trim();
    if (v.length > max) throw new BookingError("INVALID_INPUT", `${label} dài quá ${max} ký tự.`);
    return v || null;
  };
  const hotline = clean(info.hotline, 20, "Hotline");
  if (hotline && !/^[0-9+ .()-]{6,20}$/.test(hotline)) throw new BookingError("INVALID_INPUT", "Hotline chỉ gồm số, dấu cách, +, -, .");
  const mapUrl = clean(info.mapUrl, 500, "Liên kết bản đồ");
  if (mapUrl) {
    let ok = false;
    try {
      ok = new URL(mapUrl).protocol === "https:";
    } catch {}
    if (!ok) throw new BookingError("INVALID_INPUT", "Liên kết bản đồ phải bắt đầu bằng https://");
  }
  db()
    .prepare("UPDATE branches SET address = ?, hotline = ?, map_url = ?, description = ?, amenities = ? WHERE id = ?")
    .run(
      clean(info.address, 200, "Địa chỉ"),
      hotline,
      mapUrl,
      clean(info.description, 1500, "Giới thiệu"),
      clean(info.amenities, 800, "Tiện ích"),
      branchId,
    );
}

/** Lưu ảnh đã tải lên. Trả về số ảnh đã lưu. */
export async function addPhotos(branchId: string, files: File[], caption: string) {
  const list = files.filter((f) => f.size > 0);
  if (list.length === 0) throw new BookingError("INVALID_INPUT", "Chưa chọn ảnh.");
  if (list.length > 5) throw new BookingError("INVALID_INPUT", "Mỗi lần tải tối đa 5 ảnh.");
  const count = (db().prepare("SELECT COUNT(*) AS n FROM branch_photos WHERE branch_id = ?").get(branchId) as { n: number }).n;
  if (count + list.length > MAX_PHOTOS) throw new BookingError("LIMIT", `Mỗi chi nhánh tối đa ${MAX_PHOTOS} ảnh.`);
  const items: { buf: Buffer; mime: Mime }[] = [];
  for (const f of list) {
    if (f.size > MAX_PHOTO_BYTES) throw new BookingError("INVALID_INPUT", `Ảnh "${f.name}" lớn hơn 5 MB.`);
    const buf = Buffer.from(await f.arrayBuffer());
    const mime = sniffImage(buf);
    if (!mime) throw new BookingError("INVALID_INPUT", `"${f.name}" không phải ảnh JPG, PNG hoặc WebP.`);
    items.push({ buf, mime });
  }
  mkdirSync(PHOTO_DIR, { recursive: true });
  const now = new Date().toISOString();
  const cap = caption.trim().slice(0, 120) || null;
  const insert = db().prepare(
    "INSERT INTO branch_photos (id, branch_id, storage_key, mime, size_bytes, caption, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  items.forEach((it, i) => {
    const id = newId();
    const key = `${id}.${EXT[it.mime]}`;
    writeFileSync(path.join(/*turbopackIgnore: true*/ PHOTO_DIR, key), it.buf);
    insert.run(id, branchId, key, it.mime, it.buf.length, cap, count + i, now);
  });
  return items.length;
}

export function photoBranch(id: string) {
  return db().prepare("SELECT branch_id FROM branch_photos WHERE id = ?").get(id) as { branch_id: string } | undefined;
}

export function updatePhoto(id: string, caption: string, move: "up" | "down" | null) {
  const p = db().prepare("SELECT branch_id FROM branch_photos WHERE id = ?").get(id) as { branch_id: string } | undefined;
  if (!p) throw new BookingError("INVALID_INPUT", "Không tìm thấy ảnh.");
  db().prepare("UPDATE branch_photos SET caption = ? WHERE id = ?").run(caption.trim().slice(0, 120) || null, id);
  if (move) {
    const ids = listPhotos(p.branch_id).map((x) => x.id);
    const i = ids.indexOf(id);
    const j = move === "up" ? i - 1 : i + 1;
    if (j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]];
    const set = db().prepare("UPDATE branch_photos SET sort_order = ? WHERE id = ?");
    ids.forEach((x, k) => set.run(k, x));
  }
}

export function deletePhoto(id: string) {
  const p = db().prepare("SELECT storage_key FROM branch_photos WHERE id = ?").get(id) as { storage_key: string } | undefined;
  if (!p) return;
  db().prepare("DELETE FROM branch_photos WHERE id = ?").run(id);
  rmSync(path.join(/*turbopackIgnore: true*/ PHOTO_DIR, path.basename(p.storage_key)), { force: true });
}

/** Ảnh của chi nhánh đang mở bán công khai; null nếu không có hoặc chi nhánh ẩn. */
export function readPublicPhoto(id: string): { body: Buffer; mime: string } | null {
  const p = db()
    .prepare(
      `SELECT p.storage_key, p.mime FROM branch_photos p JOIN branches b ON b.id = p.branch_id
       WHERE p.id = ? AND b.is_public = 1 AND b.closed_on IS NULL`,
    )
    .get(id) as { storage_key: string; mime: string } | undefined;
  if (!p) return null;
  const file = path.join(/*turbopackIgnore: true*/ PHOTO_DIR, path.basename(p.storage_key));
  if (!existsSync(file)) return null;
  return { body: readFileSync(file), mime: p.mime };
}

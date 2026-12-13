/** Giới thiệu chi nhánh trên trang chủ: thông tin, ảnh sân (kiểm tra định dạng, giới hạn, thứ tự, xóa). Chạy: npm test */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "smartcourt-profile-"));
process.env.SMARTCOURT_DB = path.join(dir, "test.db");
process.env.SMARTCOURT_SECRET = "test-secret";
process.env.SMARTCOURT_PHOTO_DIR = path.join(dir, "photos");

const { db } = await import("../src/lib/db");
const bp = await import("../src/lib/branchProfile");

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const file = (bytes: Uint8Array, name = "a.jpg") => new File([new Uint8Array(bytes)], name);

before(() => {
  const t = "2027-01-01T00:00:00.000Z";
  db().prepare("INSERT INTO organizations VALUES ('org', 'ORG', 'Org', ?)").run(t);
  db()
    .prepare("INSERT INTO branches (id, organization_id, code, slug, name, opened_on, created_at, is_public) VALUES ('A', 'org', 'A', 'a', 'A', '2027-01-01', ?, 1)")
    .run(t);
  db()
    .prepare("INSERT INTO branches (id, organization_id, code, slug, name, opened_on, created_at, is_public) VALUES ('B', 'org', 'B', 'b', 'B', '2027-01-01', ?, 0)")
    .run(t);
});
after(() => {
  db().close();
  rmSync(dir, { recursive: true, force: true });
});

test("lưu thông tin giới thiệu và kiểm tra dữ liệu", () => {
  bp.saveBranchInfo("A", {
    address: " 12 Lê Lợi, Q.1 ",
    hotline: "0900 123 456",
    mapUrl: "https://maps.app.goo.gl/abc",
    description: "Sân trong nhà",
    amenities: "Bãi xe\n\n Cho thuê vợt \n",
  });
  const p = bp.branchProfile("A")!;
  assert.equal(p.address, "12 Lê Lợi, Q.1");
  assert.deepEqual(p.amenities, ["Bãi xe", "Cho thuê vợt"]);
  const base = { address: "", hotline: "", mapUrl: "", description: "", amenities: "" };
  assert.throws(() => bp.saveBranchInfo("A", { ...base, mapUrl: "javascript:alert(1)" }), /https/);
  assert.throws(() => bp.saveBranchInfo("A", { ...base, mapUrl: "http://maps.example" }), /https/);
  assert.throws(() => bp.saveBranchInfo("A", { ...base, hotline: "gọi tôi" }), /Hotline/);
  bp.saveBranchInfo("A", base);
  assert.equal(bp.branchProfile("A")!.address, null);
});

test("chỉ nhận ảnh thật, đổi thứ tự, xóa tệp", async () => {
  await assert.rejects(bp.addPhotos("A", [file(new TextEncoder().encode("<svg onload=x>"), "x.jpg")], ""), /không phải ảnh/);
  await assert.rejects(bp.addPhotos("A", [], ""), /Chưa chọn/);
  assert.equal(await bp.addPhotos("A", [file(JPG), file(PNG, "b.png")], "Sân A01"), 2);
  const [a, b] = bp.listPhotos("A");
  assert.equal(a.caption, "Sân A01");
  assert.equal(bp.readPublicPhoto(b.id)!.mime, "image/png");

  bp.updatePhoto(b.id, "Toàn cảnh", "up");
  assert.deepEqual(bp.listPhotos("A").map((p) => p.id), [b.id, a.id]);
  assert.equal(bp.listPhotos("A")[0].caption, "Toàn cảnh");

  bp.deletePhoto(a.id);
  assert.equal(bp.listPhotos("A").length, 1);
  assert.equal(readdirSync(bp.PHOTO_DIR).length, 1);
  assert.equal(bp.readPublicPhoto(a.id), null);
});

test("ảnh của chi nhánh ẩn không xem công khai được; giới hạn số ảnh", async () => {
  await bp.addPhotos("B", [file(JPG)], "");
  const [hidden] = bp.listPhotos("B");
  assert.equal(bp.readPublicPhoto(hidden.id), null);
  await assert.rejects(bp.addPhotos("A", Array.from({ length: 6 }, () => file(JPG)), ""), /5 ảnh/);
  const big = new Uint8Array(bp.MAX_PHOTO_BYTES + 1);
  big.set(JPG);
  await assert.rejects(bp.addPhotos("A", [file(big)], ""), /5 MB/);
  assert.ok(existsSync(bp.PHOTO_DIR));
});

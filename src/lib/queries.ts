import "server-only";
import { connection } from "next/server";
import { db } from "./db";
import { localNow } from "./time";

export type PublicBranch = {
  id: string;
  code: string;
  slug: string;
  name: string;
  address: string | null;
  hotline: string | null;
  map_url: string | null;
  timezone: string;
  slot_minutes: number;
  min_booking_minutes: number;
};

export type Court = { id: string; code: string; name: string };
export type OpeningHour = { weekday: number; open_time: string; close_time: string };
export type PriceRule = {
  court_id: string | null;
  weekday: number | null;
  start_time: string;
  end_time: string;
  price_per_hour: number;
};

const BRANCH_COLUMNS =
  "id, code, slug, name, address, hotline, map_url, timezone, slot_minutes, min_booking_minutes";

/** Chi nhánh đang mở bán công khai. */
export async function getPublicBranches(): Promise<(PublicBranch & { court_count: number })[]> {
  await connection();
  return db()
    .prepare(
      `SELECT ${BRANCH_COLUMNS.split(", ").map((c) => "b." + c).join(", ")},
              (SELECT COUNT(*) FROM courts c WHERE c.branch_id = b.id AND c.closed_on IS NULL) AS court_count
       FROM branches b
       WHERE b.is_public = 1 AND b.closed_on IS NULL
       ORDER BY b.code`,
    )
    .all() as (PublicBranch & { court_count: number })[];
}

/** Thông tin công khai của một chi nhánh. Chi nhánh ẩn trả về null. */
export async function getPublicBranch(slug: string) {
  await connection();
  const branch = db()
    .prepare(`SELECT ${BRANCH_COLUMNS} FROM branches WHERE slug = ? AND is_public = 1 AND closed_on IS NULL`)
    .get(slug.toLowerCase()) as PublicBranch | undefined;
  if (!branch) return null;
  return { branch, ...branchDetails(branch.id, branch.timezone) };
}

/** Sân, giờ mở cửa và bảng giá đang hiệu lực của chi nhánh. */
export function branchDetails(branchId: string, timezone: string) {
  const today = localNow(timezone).date;
  const courts = db()
    .prepare(
      `SELECT id, code, name FROM courts
       WHERE branch_id = ? AND opened_on <= ? AND (closed_on IS NULL OR closed_on > ?)
       ORDER BY sort_order, code`,
    )
    .all(branchId, today, today) as Court[];
  const hours = db()
    .prepare("SELECT weekday, open_time, close_time FROM opening_hours WHERE branch_id = ? ORDER BY weekday")
    .all(branchId) as OpeningHour[];
  const prices = db()
    .prepare(
      `SELECT court_id, weekday, start_time, end_time, price_per_hour FROM price_rules
       WHERE branch_id = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)
       ORDER BY priority DESC, start_time`,
    )
    .all(branchId, today, today) as PriceRule[];
  return { courts, hours, prices };
}

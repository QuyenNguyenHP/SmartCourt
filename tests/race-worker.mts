// Tiến trình con cho bài thử tranh chấp: cố giữ A03 18:00–19:00 ngày 14/12/2026.
const { createHold } = await import("../src/lib/booking");
const { getBranchBySlug, BookingError } = await import("../src/lib/schedule");

const phone = process.argv[2];
try {
  createHold(
    {
      branch: getBranchBySlug("a", { publicOnly: true })!,
      courtId: "A03",
      date: "2026-12-14",
      start: "18:00",
      end: "19:00",
      customer: { name: "Race", phone },
      requestId: `race-${phone}-${process.pid}`,
      source: "web",
    },
    new Date("2026-12-13T05:00:00.000Z"),
  );
  process.stdout.write("OK");
} catch (err) {
  process.stdout.write(err instanceof BookingError ? err.code : `ERR ${(err as Error).message}`);
}

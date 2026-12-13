import { readPublicPhoto } from "@/lib/branchProfile";

export async function GET(_req: Request, ctx: RouteContext<"/api/branch-photos/[id]">) {
  const { id } = await ctx.params;
  const photo = /^[A-Za-z0-9_-]{8,64}$/.test(id) ? readPublicPhoto(id) : null;
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.body), {
    headers: {
      "Content-Type": photo.mime,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

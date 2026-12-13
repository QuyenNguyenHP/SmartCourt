import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PublicShell } from "@/components/brand";
import { getPublicBranch } from "@/lib/queries";
import { Chat } from "./Chat";
import { newId } from "@/lib/crypto";

export const metadata = { title: "Chat đặt sân" };

async function Conversation({ params }: PageProps<"/[branch]/chat">) {
  const { branch } = await params;
  const data = await getPublicBranch(branch);
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex items-center justify-between">
        <Link href="/" className="text-sm text-dq-mut">← Trang chủ</Link>
        <Link href={`/${branch}/book`} className="btn sm">Tự chọn giờ</Link>
      </div>
      <p className="tag">Trợ lý SmartCourt</p>
      <h1 className="mt-1 mb-5 text-3xl font-extrabold tracking-tight">Chat đặt sân</h1>
      <Chat slug={branch} requestId={newId(16)} ai={!!process.env.OPENAI_API_KEY} />
    </div>
  );
}

export default function ChatPage(props: PageProps<"/[branch]/chat">) {
  return <PublicShell><Suspense fallback={<p>Đang tải…</p>}><Conversation {...props} /></Suspense></PublicShell>;
}

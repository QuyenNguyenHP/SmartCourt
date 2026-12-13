import Image from "next/image";
import { CopyButton } from "@/app/booking/[id]/Live";

export function LookupPass({ code, qr }: { code: string; qr: string }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dq-line p-4 text-center sm:flex-row sm:text-left">
      <Image src={qr} unoptimized width={144} height={144} className="rounded-lg" alt="QR tra cứu lịch đặt sân" />
      <div>
        <p className="tag">Mã tra cứu đặt sân</p>
        <p className="my-1 font-mono text-2xl font-semibold tracking-wider">{code}</p>
        <p className="text-sm text-dq-mut">Quét QR hoặc nhập mã trên trang chủ để xem lại lịch.</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
          <CopyButton text={code} label="Chép mã" />
          <a className="btn sm" href={qr} download={`SmartCourt-${code}.png`}>Lưu QR</a>
        </div>
      </div>
    </div>
  );
}

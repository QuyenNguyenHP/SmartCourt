"use client";

import { useRef, useState } from "react";

type Photo = { id: string; caption: string | null };

/** Ô lưới cho ảnh thứ i khi có n ảnh: ảnh đầu luôn lớn, các ảnh còn lại lấp kín phần bên cạnh. */
function tile(i: number, n: number) {
  if (n === 1) return "col-span-4 row-span-2";
  if (i === 0) return "col-span-4 row-span-2 sm:col-span-2";
  if (n === 2) return "col-span-4 sm:col-span-2 sm:row-span-2";
  if (n === 3) return "col-span-2 sm:row-span-1";
  if (n === 4) return i === 3 ? "col-span-4 sm:col-span-2" : "col-span-2 sm:col-span-1";
  return "col-span-2 sm:col-span-1";
}

/** Lưới ảnh sân: ảnh đầu lớn, bấm vào để xem cỡ lớn. */
export function Gallery({ photos, name }: { photos: Photo[]; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(0);
  const show = (i: number) => {
    setOpen(i);
    dialog.current?.showModal();
  };
  const step = (d: number) => setOpen((i) => (i + d + photos.length) % photos.length);
  const cur = photos[open];
  const shown = photos.slice(0, 5);
  const more = photos.length - shown.length;

  return (
    <>
      <div className="grid auto-rows-[120px] grid-cols-4 gap-2 sm:auto-rows-[150px] lg:auto-rows-[170px]">
        {shown.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onClick={() => show(i)}
            className={`group relative overflow-hidden rounded-[10px] border border-dq-line ${tile(i, shown.length)}`}
            aria-label={`Xem ảnh ${i + 1}${p.caption ? `: ${p.caption}` : ""}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/branch-photos/${p.id}`}
              alt={p.caption ?? `Ảnh ${name}`}
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            {p.caption && i === 0 && (
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-dq-bg/90 to-transparent px-3 pt-6 pb-2 text-left text-sm">
                {p.caption}
              </span>
            )}
            {more > 0 && i === shown.length - 1 && (
              <span className="absolute inset-0 flex items-center justify-center bg-dq-bg/70 font-mono text-xl font-semibold">+{more}</span>
            )}
          </button>
        ))}
      </div>

      <dialog
        ref={dialog}
        className="m-auto max-h-[92vh] w-[min(1100px,94vw)] rounded-[14px] border border-dq-line bg-dq-bg p-0 text-dq-txt backdrop:bg-black/80"
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
      >
        {cur && (
          <figure className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/branch-photos/${cur.id}`} alt={cur.caption ?? `Ảnh ${name}`} className="max-h-[80vh] w-full object-contain" />
            <figcaption className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-dq-mut">{cur.caption ?? name}</span>
              <span className="font-mono text-xs text-dq-mut">
                {open + 1}/{photos.length}
              </span>
            </figcaption>
            {photos.length > 1 && (
              <>
                <button type="button" onClick={() => step(-1)} className="btn absolute top-1/2 left-3 -translate-y-1/2" aria-label="Ảnh trước">
                  ‹
                </button>
                <button type="button" onClick={() => step(1)} className="btn absolute top-1/2 right-3 -translate-y-1/2" aria-label="Ảnh sau">
                  ›
                </button>
              </>
            )}
            <button type="button" onClick={() => dialog.current?.close()} className="btn sm absolute top-3 right-3" aria-label="Đóng">
              ✕
            </button>
          </figure>
        )}
      </dialog>
    </>
  );
}

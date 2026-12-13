"use client";

// The full-screen photo viewer of the Gallery page (public albums and trip albums)
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, Download, MapPin, X } from "lucide-react";
import type { GalleryItem } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");

// ---------- Full-screen viewer ----------

export default function Viewer({
  albumName,
  photos,
  index,
  onIndex,
  onClose,
  onNext,
  onPrev,
  downloadUrl,
}: {
  albumName: string;
  photos: Pick<GalleryItem, "id" | "title" | "location" | "image">[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
  downloadUrl?: (id: string) => string; // trip albums: the full size photo
}) {
  const t = useTranslations("Gallery");
  const current = photos[index];
  const strip = useRef<HTMLDivElement>(null);

  // Keep the current thumbnail in view
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [index]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex flex-col bg-[#060e0a]/97 backdrop-blur-md"
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-4 px-5 py-4 text-white md:px-10">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold uppercase tracking-[0.3em] text-[#c5a86d]">{albumName}</p>
          <p className="mt-1 text-xs text-zinc-400">
            {pad(index + 1)} / {pad(photos.length)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
        {downloadUrl && (
          <a
            href={downloadUrl(current.id)}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[#c5a86d] px-5 text-sm font-semibold text-[#0e1d16] transition-colors hover:bg-white"
          >
            <Download size={16} /> <span className="hidden sm:inline">{t("download")}</span>
          </a>
        )}
        <button
          onClick={onClose}
          aria-label={t("close")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 transition-all hover:bg-white hover:text-[#0e1d16]"
        >
          <X size={20} />
        </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 md:px-24">
        {photos.length > 1 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPrev();
            }}
            aria-label={t("previous")}
            className="absolute left-3 z-10 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-all hover:border-[#c5a86d] hover:bg-[#c5a86d] hover:text-[#0e1d16] md:left-8"
          >
            <ChevronLeft size={22} />
          </button>
        )}
        <AnimatePresence mode="wait">
          <motion.img
            key={current.id}
            src={current.image}
            alt={current.title}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.25 }}
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />
        </AnimatePresence>
        {photos.length > 1 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onNext();
            }}
            aria-label={t("next")}
            className="absolute right-3 z-10 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-all hover:border-[#c5a86d] hover:bg-[#c5a86d] hover:text-[#0e1d16] md:right-8"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>

      <div className="px-6 pt-5 text-center text-white" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-serif text-xl md:text-2xl">{current.title}</h3>
        {current.location && (
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <MapPin size={12} className="text-[#c5a86d]" /> {current.location}
          </p>
        )}
      </div>

      {photos.length > 1 && (
        <div ref={strip} className="mx-auto flex max-w-full gap-2 overflow-x-auto px-6 pb-5 pt-4 [scrollbar-width:none]" onClick={(e) => e.stopPropagation()}>
          {photos.map((p, i) => (
            <button
              key={p.id}
              data-i={i}
              onClick={() => onIndex(i)}
              aria-label={`${i + 1} / ${photos.length}`}
              className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-md transition-all ${
                i === index ? "opacity-100 ring-2 ring-[#c5a86d]" : "opacity-40 hover:opacity-80"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- small thumbnails of photos already loaded */}
              <img src={p.image} alt="" className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}

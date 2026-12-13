"use client";

// Pieces shared by Admin > Gallery (the albums) and an album's page (its photos)
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Globe, Images, Lock, LockOpen, Pencil, RefreshCw, Trash2 } from "lucide-react";
import type { AlbumVisibility, GalleryAlbum, GalleryAlbumInput, GalleryItem } from "@/lib/types";
import { Button, Card, Modal, inputClass, labelClass } from "../components/ui";

// An album's card: its cover, name, description and number of photos
export function AlbumCard({
  album,
  cover,
  count,
  onEdit,
  onDelete,
}: {
  album: GalleryAlbum;
  cover: string | null;
  count: number;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <Card className="group flex h-full flex-col overflow-hidden transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg">
      <Link href={`/admin/gallery/${album.id}`} className="relative block aspect-[4/3] bg-[#12231a]">
        {cover ? (
          <Image src={cover} alt={album.name} fill unoptimized sizes="(max-width: 768px) 100vw, 33vw" className="object-cover transition-transform duration-700 group-hover:scale-105" />
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/40">
            <Images className="size-8" />
            <span className="text-xs">No photos yet</span>
          </span>
        )}
        <span className="absolute bottom-3 left-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
          {count} photo{count === 1 ? "" : "s"}
        </span>
        {album.visibility !== "public" && <VisibilityBadge visibility={album.visibility} className="absolute left-3 top-3" />}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <Link href={`/admin/gallery/${album.id}`} className="font-semibold leading-snug hover:text-[#2E7D5B]">
          {album.name}
        </Link>
        <p className="mt-1 line-clamp-2 text-xs text-[#0a120b]/55">{album.description || "No description yet."}</p>
        <div className="mt-auto flex justify-end gap-1 pt-3">
          <button onClick={onEdit} className="cursor-pointer rounded-lg p-2 text-[#0a120b]/55 hover:bg-[#0a120b]/5" aria-label={`Edit ${album.name}`}>
            <Pencil className="size-4" />
          </button>
          <button onClick={onDelete} className="cursor-pointer rounded-lg p-2 text-[#0a120b]/55 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${album.name}`}>
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>
    </Card>
  );
}

// The three ways an album can be seen on the Gallery page
export const VISIBILITIES: { value: AlbumVisibility; label: string; text: string; icon: typeof Globe }[] = [
  { value: "public", label: "Public", text: "Everyone sees every photo.", icon: Globe },
  { value: "private", label: "Private", text: "The album is listed, but every photo needs the password.", icon: Lock },
  { value: "hybrid", label: "Hybrid", text: "Some photos are public, the others need the password. You choose photo by photo.", icon: LockOpen },
];

export function VisibilityBadge({ visibility, className = "" }: { visibility: AlbumVisibility; className?: string }) {
  const v = VISIBILITIES.find((x) => x.value === visibility)!;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${visibility === "public" ? "bg-white/90 text-[#0a120b]" : "bg-[#c5a86d] text-[#0a120b]"} ${className}`}>
      <v.icon className="size-3" /> {v.label}
    </span>
  );
}

// A new album password, e.g. "K7PQM3XRTW" (no 0/O or 1/I/L, easy to read out)
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newAlbumPassword() {
  const random = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(random, (n) => LETTERS[n % LETTERS.length]).join("");
}

// As the server keeps it: capitals and digits only
const cleanPassword = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");

// New album / edit an album: its name, description, who sees it and its password
export function AlbumForm({
  initial,
  photos = [],
  onClose,
  onSave,
}: {
  initial?: GalleryAlbum;
  photos?: GalleryItem[]; // the album's photos (to say what a new visibility changes)
  onClose: () => void;
  onSave: (input: GalleryAlbumInput) => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [visibility, setVisibility] = useState<AlbumVisibility>(initial?.visibility ?? "public");
  const [password, setPassword] = useState(initial?.password ?? "");
  const [saving, setSaving] = useState(false);
  const needsPassword = visibility !== "public";
  const code = cleanPassword(password);
  const passwordOk = !needsPassword || code.length >= 6;

  // What saving does to the photos already in the album
  const publicCount = photos.filter((p) => !p.private).length;
  const privateCount = photos.length - publicCount;
  const changes =
    initial && visibility !== initial.visibility
      ? visibility === "private" && publicCount > 0
        ? `${publicCount} public photo${publicCount === 1 ? "" : "s"} will become private and get our logo. This takes a few seconds per photo.`
        : visibility === "public" && privateCount > 0
          ? `${privateCount} private photo${privateCount === 1 ? "" : "s"} will become public (without the logo), for everyone to see.`
          : visibility === "hybrid"
            ? "Every photo stays as it is: make them private or public one by one on the album page."
            : null
      : null;

  const choose = (v: AlbumVisibility) => {
    setVisibility(v);
    if (v !== "public" && !password) setPassword(newAlbumPassword());
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || !passwordOk) return;
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        coverId: initial?.coverId ?? null,
        visibility,
        password: code || null,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? "Edit album" : "New album"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!name.trim() || !passwordOk || saving} onClick={() => submit()}>{saving ? "Saving…" : initial ? "Save" : "Create album"}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className={labelClass}>Name *</label>
          <input autoFocus className={inputClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gorillas of the Virunga" />
        </div>
        <div>
          <label className={labelClass}>Description</label>
          <textarea
            rows={4}
            className={`${inputClass} resize-none`}
            value={description}
            maxLength={1000}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this album shows, e.g. our trekking days in Volcanoes National Park, close to the mountain gorilla families."
          />
          <p className="mt-1 text-right text-[11px] text-[#0a120b]/40">{description.length}/1000</p>
        </div>

        {/* Who sees the photos */}
        <fieldset>
          <legend className={labelClass}>Who sees the photos</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {VISIBILITIES.map((v) => {
              const on = visibility === v.value;
              return (
                <label
                  key={v.value}
                  className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors ${on ? "border-[#2E7D5B] bg-[#2E7D5B]/8 ring-1 ring-[#2E7D5B]" : "border-[#0a120b]/12 hover:border-[#0a120b]/30"}`}
                >
                  <input type="radio" name="visibility" value={v.value} checked={on} onChange={() => choose(v.value)} className="sr-only" />
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <v.icon className="size-4" /> {v.label}
                  </span>
                  <span className="text-xs leading-snug text-[#0a120b]/55">{v.text}</span>
                </label>
              );
            })}
          </div>
          {changes && <p className="mt-2 text-xs text-[#8a6d2f]">{changes}</p>}
        </fieldset>

        {needsPassword && (
          <div className="rounded-xl border border-[#c5a86d]/60 bg-[#c5a86d]/8 p-4">
            <label className={labelClass}>Password *</label>
            <div className="flex gap-2">
              <input
                className={`${inputClass} font-mono uppercase tracking-widest`}
                value={password}
                maxLength={40}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="e.g. SMITH2026"
              />
              <Button type="button" variant="secondary" onClick={() => setPassword(newAlbumPassword())} title="Make a new random password">
                <RefreshCw className="size-4" />
              </Button>
            </div>
            <p className={`mt-1 text-xs ${passwordOk ? "text-[#0a120b]/50" : "text-red-600"}`}>
              {!passwordOk
                ? "At least 6 letters or numbers."
                : initial?.password && code !== initial.password
                  ? "Saving a new password locks the private photos again for everyone who used the old one."
                  : "Give it to the travelers of this trip. At least 6 letters or numbers; capitals, spaces and dashes do not matter. Their downloads carry our logo."}
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
}

// Edit a photo: its title, place, and the album it is in (to move it)
export function PhotoForm({
  initial,
  albums,
  onClose,
  onSave,
}: {
  initial: GalleryItem;
  albums: GalleryAlbum[];
  onClose: () => void;
  onSave: (photo: GalleryItem) => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      await onSave(form);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit photo"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!form.title.trim() || saving} onClick={submit}>{saving ? "Saving…" : "Save"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="relative aspect-video overflow-hidden rounded-xl bg-[#12231a]">
          <Image src={form.image} alt={form.title} fill unoptimized className="object-contain" />
        </div>
        <div>
          <label className={labelClass}>Title</label>
          <input className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>Location</label>
          <input className={inputClass} value={form.location ?? ""} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. Volcanoes National Park" />
        </div>
        {initial.private ? (
          <p className="text-xs text-[#0a120b]/50">This photo is private: it cannot be moved to another album (make it public first).</p>
        ) : (
          <div>
            <label className={labelClass}>Album</label>
            <select className={inputClass} value={form.albumId} onChange={(e) => setForm({ ...form, albumId: e.target.value })}>
              {/* Public photos go to public or hybrid albums (private albums add our logo on upload) */}
              {albums
                .filter((a) => a.visibility !== "private" || a.id === initial.albumId)
                .map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
            </select>
            {form.albumId !== initial.albumId && <p className="mt-1 text-xs text-[#8a6d2f]">The photo moves to this album when you save.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}

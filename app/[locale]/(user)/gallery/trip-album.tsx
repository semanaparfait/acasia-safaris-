"use client";

// Private photos on /gallery (Admin > Gallery: private and hybrid albums).
//   - private album: /gallery?album=<id> asks for the album's password before showing anything
//   - hybrid album: its public photos are shown (lockedView), with a box asking for the password
// With the password the visitor sees the whole album, picks photos one by one (or all) and
// downloads them, full size, with our logo. The password gives a link token (30 days),
// kept in this browser so the album stays open.
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Check, Download, Images, KeyRound, Loader2, Lock, LockOpen, MapPin, X } from "lucide-react";
import { api } from "@/lib/api";
import type { TripAlbum } from "@/lib/types";
import Viewer from "./viewer";

const storageKey = (id: string) => `acacia-trip-album:${id}`;

const readToken = (id: string) => {
  try {
    return localStorage.getItem(storageKey(id));
  } catch {
    return null; // private browsing: the password is asked each time
  }
};

const saveToken = (id: string, token: string) => {
  try {
    localStorage.setItem(storageKey(id), token);
  } catch {
    // not kept: fine
  }
};

const forgetToken = (id: string) => {
  try {
    localStorage.removeItem(storageKey(id));
  } catch {
    // nothing to forget
  }
};

// ---------- The password ----------

function PasswordForm({ albumId, onUnlocked, dark = false }: { albumId: string; onUnlocked: (token: string) => void; dark?: boolean }) {
  const t = useTranslations("Gallery.trip");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await api<{ token: string }>(`/gallery/albums/${albumId}/unlock`, { method: "POST", body: { password } });
      onUnlocked(token);
    } catch (err) {
      const message = (err as Error).message;
      setError(/too many/i.test(message) ? t("tooMany") : /reach the server/i.test(message) ? t("offline") : t("wrongPassword"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="w-full max-w-md">
      <label htmlFor="trip-password" className={`mb-2 block text-[11px] font-semibold uppercase tracking-[0.25em] ${dark ? "text-white/60" : "text-[#0a120b]/50"}`}>
        {t("passwordLabel")}
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <KeyRound size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 ${dark ? "text-[#c5a86d]" : "text-[#b28236]"}`} />
          <input
            id="trip-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={60}
            placeholder={t("passwordPlaceholder")}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "trip-password-error" : undefined}
            className={`w-full rounded-full py-3.5 pl-11 pr-5 font-mono text-sm uppercase tracking-[0.2em] outline-none transition-colors placeholder:font-sans placeholder:normal-case placeholder:tracking-normal ${
              dark
                ? "border border-white/20 bg-white/10 text-white placeholder:text-white/40 focus:border-[#c5a86d]"
                : "border border-[#0a120b]/15 bg-white text-[#0a1811] placeholder:text-[#0a120b]/35 focus:border-[#b28236]"
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={!password.trim() || busy}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#c5a86d] px-7 py-3.5 text-sm font-semibold text-[#0e1d16] transition-colors hover:bg-[#b69656] disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <LockOpen size={16} />} {busy ? t("opening") : t("open")}
        </button>
      </div>
      {error && (
        <p id="trip-password-error" role="alert" className={`mt-3 text-sm ${dark ? "text-red-300" : "text-red-700"}`}>
          {error}
        </p>
      )}
    </form>
  );
}

// ---------- One private or hybrid album ----------

type State = "checking" | "locked" | "ready";

export default function TripAlbumView({
  id,
  name,
  privateCount,
  onAlbum,
  lockedView,
}: {
  id: string;
  name: string;
  privateCount: number;
  onAlbum: (id: string | null) => void;
  // Hybrid albums: what to show before the password (the public photos), with the password box in it
  lockedView?: (passwordBox: React.ReactNode) => React.ReactNode;
}) {
  const t = useTranslations("Gallery.trip");
  const tg = useTranslations("Gallery");
  const locale = useLocale();
  const [state, setState] = useState<State>("checking");
  const [album, setAlbum] = useState<TripAlbum | null>(null);
  const [expired, setExpired] = useState(false);
  const [attempt, setAttempt] = useState(0); // a new password was typed: load again
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const token = readToken(id);
    const lang = locale === "fr" || locale === "sw" ? `&lang=${locale}` : "";
    const load = token ? api<TripAlbum>(`/gallery/trip/albums/${id}?t=${encodeURIComponent(token)}${lang}`) : Promise.reject(new Error("locked"));
    load
      .then((a) => {
        if (!live) return;
        setAlbum(a);
        setSelected(new Set());
        setState("ready");
      })
      .catch((err) => {
        if (!live) return;
        if (token) {
          // Expired, or the password changed: ask for it again
          if (!/reach the server/i.test((err as Error).message)) forgetToken(id);
          setExpired(true);
        }
        setState("locked");
      });
    return () => {
      live = false;
    };
  }, [id, locale, attempt]);

  const unlocked = (token: string) => {
    saveToken(id, token);
    setExpired(false);
    setState("checking");
    setAttempt((n) => n + 1);
  };

  const lock = () => {
    forgetToken(id);
    setAlbum(null);
    setExpired(false);
    setState("locked");
  };

  const photos = album?.photos ?? [];
  const closeViewer = useCallback(() => setViewing(null), []);
  const next = useCallback(() => setViewing((i) => (i === null ? i : (i + 1) % photos.length)), [photos.length]);
  const prev = useCallback(() => setViewing((i) => (i === null ? i : (i - 1 + photos.length) % photos.length)), [photos.length]);

  useEffect(() => {
    if (viewing === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeViewer();
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [viewing, closeViewer, next, prev]);

  const back = (
    <button onClick={() => onAlbum(null)} className="inline-flex items-center gap-1.5 text-xs text-zinc-300 transition-colors hover:text-white">
      <ArrowLeft size={14} /> {tg("gallery")}
    </button>
  );

  if (state !== "ready" || !album) {
    // Hybrid album: the public photos, with this box for the private ones
    if (lockedView) {
      return lockedView(
        <div className="flex flex-col gap-6 rounded-3xl bg-[#0a1811] p-8 text-white md:flex-row md:items-center md:justify-between md:p-10">
          <div className="max-w-md">
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[#c5a86d]/40 bg-[#c5a86d]/10 text-[#c5a86d]">
              <Lock size={20} />
            </span>
            <h2 className="mt-5 font-serif text-2xl leading-snug md:text-3xl">{t("hybridTitle", { count: privateCount })}</h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">{expired ? t("expired") : t("hybridText")}</p>
          </div>
          {state === "checking" ? (
            <p className="flex items-center gap-3 text-sm text-zinc-300">
              <Loader2 size={18} className="animate-spin text-[#c5a86d]" /> {t("loading")}
            </p>
          ) : (
            <PasswordForm dark albumId={id} onUnlocked={unlocked} />
          )}
        </div>,
      );
    }
    return (
      <section className="relative flex min-h-[78vh] items-center bg-[#0a1811] px-6 text-white">
        <div className="mx-auto w-full max-w-3xl pb-20 pt-36">
          {back}
          {state === "checking" ? (
            <p className="mt-16 flex items-center gap-3 text-sm text-zinc-300">
              <Loader2 size={18} className="animate-spin text-[#c5a86d]" /> {t("loading")}
            </p>
          ) : (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
              <span className="mt-12 inline-flex items-center gap-2 rounded-full border border-[#c5a86d]/40 bg-[#c5a86d]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.25em] text-[#c5a86d]">
                <Lock size={11} /> {t("privateAlbum")}
              </span>
              <h1 className="mt-6 font-serif text-4xl uppercase leading-tight tracking-wide md:text-5xl">{name}</h1>
              <p className="mt-4 max-w-lg text-sm leading-relaxed text-zinc-300 md:text-base">
                {expired ? t("expired") : t("lockedText", { count: privateCount })}
              </p>
              <div className="mt-10">
                <PasswordForm dark albumId={id} onUnlocked={unlocked} />
              </div>
            </motion.div>
          )}
        </div>
      </section>
    );
  }

  const count = photos.length;
  const allSelected = count > 0 && selected.size === count;
  const toggle = (photoId: string) =>
    setSelected((s) => {
      const copy = new Set(s);
      if (copy.has(photoId)) copy.delete(photoId);
      else copy.add(photoId);
      return copy;
    });
  // One photo: straight to the file. Several: a zip (the whole album if all are picked).
  const selectedLink = () => {
    const ids = [...selected];
    if (ids.length === 1) return photos.find((p) => p.id === ids[0])?.download ?? album.zip;
    return allSelected ? album.zip : `${album.zip}&ids=${ids.join(",")}`;
  };
  const banner = photos[0]?.preview;

  return (
    <>
      <AnimatePresence>
        {viewing !== null && photos[viewing] && (
          <Viewer
            albumName={album.name}
            photos={photos.map((p) => ({ id: p.id, title: p.title, location: p.location, image: p.preview }))}
            index={viewing}
            onIndex={setViewing}
            onClose={closeViewer}
            onNext={next}
            onPrev={prev}
            downloadUrl={(photoId) => photos.find((p) => p.id === photoId)?.download ?? album.zip}
          />
        )}
      </AnimatePresence>

      {/* Banner */}
      <section className="relative flex min-h-[56vh] w-full items-end bg-[#0a1811] px-6 text-white">
        {banner && (
          // eslint-disable-next-line @next/next/no-img-element -- private photo with its own link token
          <img src={banner} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0a1811] via-[#0a1811]/60 to-black/40" />
        <div className="relative z-10 mx-auto w-full max-w-7xl pb-12 pt-36">
          <nav className="flex items-center gap-2 text-xs text-zinc-300">
            {back}
            <span className="text-white/30">/</span>
            <span className="truncate text-white/80">{album.name}</span>
          </nav>
          <span className="mt-8 inline-flex items-center gap-2 rounded-full border border-[#c5a86d]/40 bg-[#c5a86d]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.25em] text-[#c5a86d]">
            <LockOpen size={11} /> {t("unlocked")}
          </span>
          <h1 className="mt-4 max-w-4xl font-serif text-4xl uppercase leading-[1.05] tracking-wide sm:text-5xl md:text-6xl">{album.name}</h1>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-zinc-300">
            <span className="inline-flex items-center gap-2">
              <Images size={16} className="text-[#c5a86d]" /> {tg("photos", { count })}
            </span>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {count > 0 && (
              <a
                href={album.zip}
                className="inline-flex items-center gap-2 rounded-full bg-[#c5a86d] px-6 py-3 text-sm font-semibold text-[#0e1d16] transition-colors hover:bg-white"
              >
                <Download size={16} /> {t("downloadAll", { count })}
              </a>
            )}
            <button
              onClick={lock}
              className="inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-3 text-sm text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <Lock size={14} /> {t("lockAgain")}
            </button>
          </div>
        </div>
      </section>

      {/* Story + how it works */}
      <section className="px-6 pt-12">
        <div className="mx-auto grid max-w-7xl gap-6 border-b border-[#0a120b]/10 pb-10 lg:grid-cols-[1fr_auto] lg:items-end">
          {album.description ? (
            <p className="max-w-3xl whitespace-pre-line font-serif text-lg leading-relaxed text-[#0a120b]/75 md:text-xl">{album.description}</p>
          ) : (
            <span />
          )}
          <p className="max-w-sm text-sm leading-relaxed text-[#0a120b]/55">{t("howTo")}</p>
        </div>
      </section>

      {/* Photos */}
      <section className="px-6 pb-32 pt-10">
        {count === 0 ? (
          <p className="py-16 text-center text-sm text-[#0a120b]/50">{tg("emptyAlbum")}</p>
        ) : (
          <>
            <div className="mx-auto mb-6 flex max-w-7xl justify-end">
              <button
                onClick={() => setSelected(allSelected ? new Set() : new Set(photos.map((p) => p.id)))}
                className="inline-flex items-center gap-2 rounded-full border border-[#0a120b]/15 px-4 py-2 text-sm font-medium transition-colors hover:border-[#0a1811] hover:bg-[#f7f5f0]"
              >
                <Check size={15} /> {allSelected ? t("clear") : t("selectAll")}
              </button>
            </div>
            <div className="mx-auto max-w-7xl columns-1 gap-5 sm:columns-2 lg:columns-3">
              {photos.map((p, i) => {
                const on = selected.has(p.id);
                return (
                  <div
                    key={p.id}
                    className={`group relative mb-5 break-inside-avoid overflow-hidden rounded-2xl bg-[#f7f5f0] transition-shadow ${on ? "ring-4 ring-[#c5a86d]" : ""}`}
                  >
                    <button onClick={() => setViewing(i)} className="block w-full text-left" aria-label={`${p.title}: ${t("view")}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- private photo with its own link token */}
                      <img src={p.preview} alt={p.title} loading="lazy" className="h-auto w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-4 pb-3 pt-10 text-white opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                        <span className="block truncate font-serif text-base">{p.title}</span>
                        {p.location && (
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-300">
                            <MapPin size={11} className="text-[#c5a86d]" /> {p.location}
                          </span>
                        )}
                      </span>
                    </button>
                    {/* Pick it (always visible: touch screens cannot hover) */}
                    <button
                      onClick={() => toggle(p.id)}
                      role="checkbox"
                      aria-checked={on}
                      aria-label={`${t("select")}: ${p.title}`}
                      className={`absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border-2 transition-all ${
                        on ? "border-[#c5a86d] bg-[#c5a86d] text-[#0e1d16]" : "border-white/90 bg-black/30 text-transparent backdrop-blur-sm hover:bg-black/50"
                      }`}
                    >
                      <Check size={16} strokeWidth={3} />
                    </button>
                    {p.private && (
                      <span className="pointer-events-none absolute bottom-3 right-3 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm" title={t("privatePhoto")}>
                        <Lock size={12} />
                      </span>
                    )}
                    <a
                      href={p.download}
                      aria-label={`${t("download")}: ${p.title}`}
                      title={t("download")}
                      className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#0e1d16] shadow transition-colors hover:bg-[#c5a86d]"
                    >
                      <Download size={15} />
                    </a>
                  </div>
                );
              })}
            </div>
            <p className="mx-auto mt-6 max-w-7xl text-center text-xs text-[#0a120b]/45">{t("watermark")}</p>
          </>
        )}
      </section>

      {/* What is picked */}
      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="fixed inset-x-0 bottom-5 z-50 flex justify-center px-4"
          >
            <div className="flex w-full max-w-xl items-center justify-between gap-3 rounded-full bg-[#0a1811] py-2 pl-6 pr-2 text-white shadow-2xl ring-1 ring-white/10">
              <span className="text-sm font-medium">{t("selected", { count: selected.size })}</span>
              <div className="flex items-center gap-1">
                <button onClick={() => setSelected(new Set())} className="flex h-10 w-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" aria-label={t("clear")} title={t("clear")}>
                  <X size={18} />
                </button>
                <a href={selectedLink()} className="inline-flex items-center gap-2 rounded-full bg-[#c5a86d] px-5 py-2.5 text-sm font-semibold text-[#0e1d16] hover:bg-white">
                  <Download size={15} /> {t("downloadSelected", { count: selected.size })}
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

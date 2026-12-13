import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AlbumVisibility, GalleryItem } from '@prisma/client';
import archiver from 'archiver';
import { createHash, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { Readable } from 'stream';
import { finished } from 'stream/promises';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { Lang } from '../translations/content';
import { TranslationsService } from '../translations/translations.service';
import { imageSize, imageType, watermark } from './watermark';

// Private photos of the Gallery. Every album is listed on /gallery, and is:
//   public  — everyone sees its photos
//   private — every photo needs the album's password
//   hybrid  — some photos are public, the others need the password
// Whoever types the password sees the whole album and downloads its photos (one, a few, or
// all in a zip), always with our logo on them.
//
// A photo's place says what it is: public photos are in the public "gallery" bucket (image = URL),
// private ones in a PRIVATE bucket (ALBUM_BUCKET, default: the chat bucket), never served by /api/files:
//   albums/<albumId>/<privateKey>/original     the photo as uploaded (to make it public again)
//   albums/<albumId>/<privateKey>/full.jpg     full size, with the logo: the download
//   albums/<albumId>/<privateKey>/preview.jpg  1600 px, with the logo: shown on the page
// Making a photo private or public moves its files, so a private photo never has a public link.
//
// The password gives a link token (30 days). Changing the password makes the old tokens useless.

export const MAX_TRIP_PHOTO = 25 * 1024 * 1024; // 25 MB: photos straight from a camera
const PREVIEW_SIDE = 1600;
const CUSTOMER_DAYS = 30;
const ADMIN_HOURS = 12;
const PASSWORD_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
export const MIN_PASSWORD = 6;
const MAX_ZIP_PHOTOS = 500;

export type PhotoSize = 'preview' | 'full';
type AlbumToken = { sub: string; purpose: 'album'; v: string };
type Photo = Pick<
  GalleryItem,
  'id' | 'albumId' | 'title' | 'image' | 'privateKey'
>;

// "smith family 2026" -> "SMITHFAMILY2026": typed the same way whatever the case, spaces or dashes
export const normalizePassword = (password: string) =>
  password.toUpperCase().replace(/[^A-Z0-9]/g, '');

// A new random password, e.g. "K7PQM3XRTW"
export const newPassword = () =>
  Array.from(
    { length: 10 },
    () => PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)],
  ).join('');

// Safe in a file name and a download header: "Day 2: Gorillas!" -> "Day 2 Gorillas"
const cleanName = (name: string) =>
  name
    .replace(/[^\w .-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

// Part of the password's hash, kept in the token: a new password makes old tokens useless
const version = (password: string) =>
  createHash('sha256').update(password).digest('hex').slice(0, 12);

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// The extension a public copy of the original gets
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

@Injectable()
export class TripAlbumsService {
  private readonly logger = new Logger(TripAlbumsService.name);
  private readonly bucket: string;
  private readonly apiUrl: string;
  private readonly converting = new Set<string>(); // albums whose photos are being moved

  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private jwt: JwtService,
    private translations: TranslationsService,
    config: ConfigService,
  ) {
    this.bucket = (
      config.get<string>('ALBUM_BUCKET') ??
      config.get<string>('CHAT_BUCKET') ??
      'chat'
    ).trim();
    this.apiUrl = (
      config.get<string>('PUBLIC_API_URL') ?? 'http://localhost:4000'
    ).replace(/\/+$/, '');
  }

  // ---------- Opening an album ----------

  // The visitor typed the album's password: a link token for it
  async unlock(albumId: string, password: string) {
    const album = await this.prisma.galleryAlbum.findUnique({
      where: { id: albumId },
      select: { visibility: true, password: true },
    });
    if (!album) throw new NotFoundException('Album not found');
    const code = normalizePassword(password ?? '');
    if (
      album.visibility === 'public' ||
      !album.password ||
      !sameText(code, album.password)
    ) {
      throw new BadRequestException(
        'This is not the password of this album. Check it and try again.',
      );
    }
    return {
      id: albumId,
      token: await this.token(albumId, album.password, `${CUSTOMER_DAYS}d`),
    };
  }

  // The whole album (public and private photos), for someone with its link token
  async album(albumId: string, token: string, lang?: Lang) {
    await this.check(token, albumId);
    const album = await this.prisma.galleryAlbum.findUniqueOrThrow({
      where: { id: albumId },
      omit: { translations: false },
    });
    const photos = await this.prisma.galleryItem.findMany({
      where: { albumId },
      orderBy: { createdAt: 'asc' },
    });
    const { name, description } = this.translations.localizeAlbum(album, lang);
    const localized = await this.translations.localizePhotos(photos, lang);
    return {
      id: album.id,
      name,
      description,
      visibility: album.visibility,
      zip: this.url(`albums/${albumId}/zip`, token),
      photos: localized.map((p) => ({
        id: p.id,
        title: p.title,
        location: p.location,
        createdAt: p.createdAt,
        private: p.privateKey !== null,
        preview: p.privateKey ? this.photoUrl(p.id, 'preview', token) : p.image,
        // Public photos are downloaded with the logo too (added on the fly)
        download: this.photoUrl(p.id, 'full', token),
      })),
    };
  }

  // ---------- Files ----------

  // A photo with the logo. The token must open the photo's album.
  async photo(photoId: string, size: PhotoSize, token: string) {
    const photo = await this.prisma.galleryItem.findUnique({
      where: { id: photoId },
      include: { album: { select: { name: true } } },
    });
    if (!photo) throw new NotFoundException('Photo not found');
    await this.check(token, photo.albumId);
    const name = this.fileName(photo);
    if (!photo.privateKey) {
      // A public photo: our logo is added now
      const bytes = await watermark(await this.storage.readByUrl(photo.image));
      return { stream: Readable.from(bytes), name };
    }
    const file = await this.storage.streamPrivate(
      this.bucket,
      this.key(photo.albumId, photo.privateKey, size),
    );
    return { stream: file.stream, name };
  }

  // Every photo of the album (or only ids), in a zip. Streamed: nothing big is kept in memory.
  async zip(albumId: string, token: string, ids?: string[]) {
    await this.check(token, albumId);
    const album = await this.prisma.galleryAlbum.findUniqueOrThrow({
      where: { id: albumId },
      select: { name: true },
    });
    const photos = await this.prisma.galleryItem.findMany({
      where: { albumId, ...(ids?.length ? { id: { in: ids } } : {}) },
      orderBy: { createdAt: 'asc' },
      take: MAX_ZIP_PHOTOS,
      include: { album: { select: { name: true } } },
    });
    if (!photos.length) throw new NotFoundException('No photos to download');

    // JPEGs are already compressed: "store" them, which is fast
    const archive = archiver('zip', { store: true });
    let current: Readable | null = null;
    let cancelled = false;
    const names = new Set<string>();
    void (async () => {
      try {
        for (const [i, photo] of photos.entries()) {
          if (cancelled) return;
          let name = this.fileName(photo, i + 1);
          if (names.has(name)) name = name.replace(/\.jpg$/, `-${i + 1}.jpg`);
          names.add(name);
          if (!photo.privateKey) {
            const bytes = await watermark(
              await this.storage.readByUrl(photo.image),
            );
            archive.append(bytes, { name });
            continue;
          }
          const file = await this.storage.streamPrivate(
            this.bucket,
            this.key(albumId, photo.privateKey, 'full'),
          );
          current = file.stream;
          archive.append(file.stream, { name });
          // One photo at a time: wait until it is written before opening the next one
          await finished(file.stream);
        }
        await archive.finalize();
      } catch (error) {
        if (!cancelled) this.logger.error(`Album zip failed: ${error}`);
        archive.abort();
      }
    })();
    return {
      stream: archive,
      name: `${cleanName(album.name) || 'Acacia Safaris'}.zip`,
      // The visitor left before the end: stop reading files
      cancel: () => {
        cancelled = true;
        current?.destroy();
        archive.abort();
      },
    };
  }

  // ---------- Admin: adding photos, making them private or public ----------

  // An uploaded photo of a private or hybrid album. Private: saved with the logo in the private
  // bucket. Public (hybrid albums only): saved in the public bucket like any gallery photo.
  async addPhoto(
    albumId: string,
    file: Express.Multer.File | undefined,
    options: { title?: string; private?: boolean } = {},
  ) {
    if (!file)
      throw new BadRequestException('Send the photo in a "file" field');
    const album = await this.prisma.galleryAlbum.findUnique({
      where: { id: albumId },
      select: { visibility: true },
    });
    if (!album) throw new NotFoundException('Album not found');
    if (album.visibility === 'public') {
      throw new BadRequestException(
        'This is a public album: add its photos with the normal upload',
      );
    }
    try {
      await imageSize(file.buffer);
    } catch {
      throw new BadRequestException(`${file.originalname} is not a photo`);
    }

    const makePrivate =
      album.visibility === 'private' || options.private !== false;
    const title = (options.title ?? file.originalname)
      .replace(/\.[^.]+$/, '')
      .trim()
      .slice(0, 120);
    const data = makePrivate
      ? {
          image: '',
          privateKey: await this.storePrivate(
            albumId,
            file.buffer,
            file.mimetype,
          ),
        }
      : {
          image: (await this.storage.upload('gallery', file)).url,
          privateKey: null,
        };
    const photo = await this.prisma.galleryItem.create({
      data: { albumId, title, ...data },
    });
    this.translations.refreshLater('album', albumId);
    return this.forAdmin([photo])[0];
  }

  // Hybrid albums: one photo becomes private (gets the logo) or public
  async setPrivate(photoId: string, makePrivate: boolean) {
    const photo = await this.prisma.galleryItem.findUnique({
      where: { id: photoId },
      include: { album: { select: { visibility: true } } },
    });
    if (!photo) throw new NotFoundException('Photo not found');
    if (photo.album.visibility !== 'hybrid') {
      throw new BadRequestException(
        'Only photos of a hybrid album can be made private or public one by one',
      );
    }
    const updated = makePrivate
      ? await this.toPrivate(photo)
      : await this.toPublic(photo);
    return this.forAdmin([updated])[0];
  }

  // After the album's visibility changed: private albums keep only private photos, public
  // albums only public ones (hybrid albums keep each photo as it is). In the background:
  // until a photo is moved the Gallery page already shows it as the album says.
  applyVisibility(albumId: string) {
    if (this.converting.has(albumId)) return;
    this.converting.add(albumId);
    void (async () => {
      try {
        // Again until nothing is left: the visibility may change while photos move
        for (;;) {
          const album = await this.prisma.galleryAlbum.findUnique({
            where: { id: albumId },
            select: { visibility: true },
          });
          const wanted = this.wanted(album?.visibility);
          if (wanted === null) return;
          const photo = await this.prisma.galleryItem.findFirst({
            where: {
              albumId,
              privateKey: wanted === 'private' ? null : { not: null },
            },
          });
          if (!photo) return;
          if (wanted === 'private') await this.toPrivate(photo);
          else await this.toPublic(photo);
        }
      } catch (error) {
        this.logger.error(`Album photos not moved: ${error}`);
      } finally {
        this.converting.delete(albumId);
      }
    })();
  }

  // The 3 files of a private photo (never throws: a missing file is not a problem)
  async removeFiles(albumId: string, privateKey: string) {
    for (const name of ['original', 'full.jpg', 'preview.jpg']) {
      await this.storage
        .deletePrivate(this.bucket, `albums/${albumId}/${privateKey}/${name}`)
        .catch(() => undefined);
    }
  }

  // Every private file of the album (it is being deleted)
  async removeAlbumFiles(albumId: string) {
    try {
      const files = await this.storage.listPrivate(
        this.bucket,
        `albums/${albumId}/`,
      );
      for (const f of files) {
        await this.storage.deletePrivate(this.bucket, f.key);
      }
    } catch (error) {
      this.logger.error(`Private album files not deleted: ${error}`);
    }
  }

  // ---------- Admin: showing the photos in the panel ----------

  // Private photos get preview links that work for a few hours (img tags cannot send the login)
  forAdmin<T extends Photo>(photos: T[]) {
    return photos.map(({ privateKey, ...p }) => ({
      ...p,
      private: privateKey !== null,
      image:
        privateKey === null
          ? p.image
          : this.photoUrl(p.id, 'preview', this.adminToken(p.albumId)),
    }));
  }

  private adminTokens = new Map<string, { token: string; until: number }>();

  // An admin's link token for the album's previews (made by the server: the password is not needed)
  private adminToken(albumId: string) {
    const cached = this.adminTokens.get(albumId);
    if (cached && cached.until > Date.now()) return cached.token;
    const token = this.jwt.sign(
      { sub: albumId, purpose: 'album', v: 'admin' } satisfies AlbumToken,
      { expiresIn: `${ADMIN_HOURS}h` },
    );
    // Reused for most of its life, so the browser can cache the previews
    const until = Date.now() + (ADMIN_HOURS - 1) * 3_600_000;
    this.adminTokens.set(albumId, { token, until });
    return token;
  }

  // ---------- Moving files ----------

  private wanted(visibility?: AlbumVisibility) {
    if (visibility === 'private') return 'private';
    if (visibility === 'public') return 'public';
    return null; // hybrid, or the album is gone
  }

  // Saves the original and the 2 copies with the logo in the private bucket; returns the privateKey
  private async storePrivate(albumId: string, bytes: Buffer, type?: string) {
    const [full, preview] = await Promise.all([
      watermark(bytes),
      watermark(bytes, { maxSide: PREVIEW_SIDE, quality: 82 }),
    ]);
    const privateKey = randomUUID();
    try {
      await Promise.all([
        this.storage.putPrivate(
          this.bucket,
          `albums/${albumId}/${privateKey}/original`,
          bytes,
          type || 'application/octet-stream',
        ),
        this.storage.putPrivate(
          this.bucket,
          this.key(albumId, privateKey, 'full'),
          full,
          'image/jpeg',
        ),
        this.storage.putPrivate(
          this.bucket,
          this.key(albumId, privateKey, 'preview'),
          preview,
          'image/jpeg',
        ),
      ]);
    } catch (error) {
      await this.removeFiles(albumId, privateKey);
      const missing = (error as { name?: string }).name === 'NoSuchBucket';
      this.logger.error(`Private photo not saved: ${error}`);
      throw new ServiceUnavailableException(
        missing
          ? `Private photos cannot be saved yet: the private storage bucket "${this.bucket}" does not exist. Create it in Neon Console > Storage.`
          : 'The photo could not be saved right now. Please try again in a minute.',
      );
    }
    return privateKey;
  }

  // Public -> private: the logo is added, the public file is deleted
  private async toPrivate(photo: Photo) {
    if (photo.privateKey) return photo as GalleryItem;
    const bytes = await this.storage.readByUrl(photo.image);
    const privateKey = await this.storePrivate(
      photo.albumId,
      bytes,
      await imageType(bytes),
    );
    const updated = await this.prisma.galleryItem.update({
      where: { id: photo.id },
      data: { privateKey, image: '' },
    });
    await this.storage.deleteByUrl(photo.image);
    return updated;
  }

  // Private -> public: the original (without the logo) goes to the public bucket
  private async toPublic(photo: Photo) {
    if (!photo.privateKey) return photo as GalleryItem;
    const key = `albums/${photo.albumId}/${photo.privateKey}/original`;
    const original = await this.storage.streamPrivate(this.bucket, key);
    const chunks: Buffer[] = [];
    for await (const chunk of original.stream) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const type = original.contentType.startsWith('image/')
      ? original.contentType
      : 'image/jpeg';
    const saved = await this.storage.save(
      'gallery',
      bytes,
      EXTENSIONS[type] ?? '.jpg',
      type,
    );
    const updated = await this.prisma.galleryItem.update({
      where: { id: photo.id },
      data: { privateKey: null, image: saved.url },
    });
    await this.removeFiles(photo.albumId, photo.privateKey);
    return updated;
  }

  // ---------- Helpers ----------

  private token(albumId: string, password: string, expiresIn: string) {
    const payload: AlbumToken = {
      sub: albumId,
      purpose: 'album',
      v: version(password),
    };
    return this.jwt.signAsync(payload, {
      expiresIn: expiresIn as `${number}d`,
    });
  }

  // The token must be an album token for this album, made with its current password
  private async check(token: string | undefined, albumId: string) {
    const refused = new ForbiddenException(
      'This link has expired or the password changed. Type the album password again.',
    );
    if (!token) throw refused;
    let payload: AlbumToken;
    try {
      payload = await this.jwt.verifyAsync<AlbumToken>(token);
    } catch {
      throw refused;
    }
    if (payload.purpose !== 'album' || payload.sub !== albumId) throw refused;
    // An admin token is made by the server for the panel (12 hours)
    if (payload.v === 'admin') return;
    const album = await this.prisma.galleryAlbum.findUnique({
      where: { id: albumId },
      select: { visibility: true, password: true },
    });
    if (
      !album?.password ||
      album.visibility === 'public' ||
      payload.v !== version(album.password)
    ) {
      throw refused;
    }
  }

  private key(albumId: string, privateKey: string, size: PhotoSize) {
    return `albums/${albumId}/${privateKey}/${size}.jpg`;
  }

  private url(path: string, token: string) {
    return `${this.apiUrl}/api/gallery/trip/${path}?t=${encodeURIComponent(token)}`;
  }

  private photoUrl(photoId: string, size: PhotoSize, token: string) {
    return this.url(`photos/${photoId}/${size}`, token);
  }

  // "003 Gorillas of the Virunga.jpg"
  private fileName(
    photo: { title: string; album: { name: string } },
    position?: number,
  ) {
    const title = cleanName(photo.title) || cleanName(photo.album.name);
    const number = position ? `${String(position).padStart(3, '0')} ` : '';
    return `${number}${title || 'Acacia Safaris'}.jpg`;
  }
}

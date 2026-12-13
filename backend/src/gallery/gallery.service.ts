import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AlbumVisibility } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { Lang } from '../translations/content';
import { TranslationsService } from '../translations/translations.service';
import { GalleryAlbumDto, GalleryItemDto } from './dto/gallery.dto';
import {
  MIN_PASSWORD,
  TripAlbumsService,
  normalizePassword,
} from './trip-albums.service';

// The gallery page: albums (a name, a description, a cover photo) and their photos.
// Photos are uploaded to the "gallery" bucket; deleting a photo or an album deletes the files.
// Private photos (private and hybrid albums, opened with the album's password): TripAlbumsService.
@Injectable()
export class GalleryService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private translations: TranslationsService,
    private trips: TripAlbumsService,
  ) {}

  // ---------- Albums ----------

  // Every album with its number of photos and the picture of its card, in the visitor's
  // language (no lang = English, as typed in Admin > Gallery). Private photos are only counted:
  // the cover and publicCount come from the photos everyone may see.
  async albums(lang?: Lang) {
    const albums = await this.prisma.galleryAlbum.findMany({
      orderBy: { createdAt: 'desc' },
      omit: { translations: false },
      include: { _count: { select: { photos: true } } },
    });
    const visible = await this.prisma.galleryItem.findMany({
      where: this.publicPhotos,
      orderBy: { createdAt: 'desc' },
      select: { id: true, albumId: true, image: true },
    });
    return albums.map(({ _count, ...album }) => {
      const own = visible.filter((p) => p.albumId === album.id);
      return {
        ...this.translations.localizeAlbum(album, lang),
        photoCount: _count.photos,
        publicCount: own.length,
        cover:
          own.find((p) => p.id === album.coverId)?.image ??
          own[0]?.image ??
          null,
      };
    });
  }

  // The photos everyone may see: public photos, except in private albums
  // (while an album turns private, its photos are hidden before they are moved)
  private readonly publicPhotos = {
    privateKey: null,
    album: { visibility: { not: 'private' as const } },
  };

  // Admin > Gallery: every album (with its password) and the picture of its card
  async adminAlbums() {
    const albums = await this.prisma.galleryAlbum.findMany({
      orderBy: { createdAt: 'desc' },
      omit: { password: false },
      include: { _count: { select: { photos: true } } },
    });
    const photos = await this.adminPhotos();
    return albums.map(({ _count, ...album }) => {
      const own = photos.filter((p) => p.albumId === album.id);
      return {
        ...album,
        photoCount: _count.photos,
        cover:
          own.find((p) => p.id === album.coverId)?.image ??
          own[0]?.image ??
          null,
      };
    });
  }

  async album(id: string) {
    const album = await this.prisma.galleryAlbum.findUnique({
      where: { id },
      omit: { password: false },
    });
    if (!album) throw new NotFoundException(`Album ${id} not found`);
    return album;
  }

  async createAlbum(dto: GalleryAlbumDto) {
    const { visibility, password } = this.access(dto);
    const album = await this.prisma.galleryAlbum.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() ?? '',
        visibility,
        password,
      },
      omit: { password: false },
    });
    this.translations.refreshLater('album', album.id); // French + Swahili, in the background
    return album;
  }

  async updateAlbum(id: string, dto: GalleryAlbumDto) {
    const old = await this.album(id);
    if (dto.coverId) {
      const photo = await this.prisma.galleryItem.findUnique({
        where: { id: dto.coverId },
        select: { albumId: true },
      });
      if (photo?.albumId !== id) {
        throw new BadRequestException(
          'The cover must be a photo of this album',
        );
      }
    }
    const { visibility, password } = this.access(dto, old);
    const album = await this.prisma.galleryAlbum.update({
      where: { id },
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() ?? '',
        coverId: dto.coverId ?? null,
        visibility,
        password,
      },
      omit: { password: false },
    });
    // Private albums keep only private photos, public albums only public ones
    if (visibility !== old.visibility) this.trips.applyVisibility(id);
    this.translations.refreshLater('album', id); // only new or changed texts
    return album;
  }

  // The album and every photo in it (their files too)
  async removeAlbum(id: string) {
    await this.album(id); // 404 if it does not exist
    const photos = await this.prisma.galleryItem.findMany({
      where: { albumId: id },
      select: { image: true },
    });
    await this.prisma.galleryAlbum.delete({ where: { id } }); // the photos go with it
    await this.trips.removeAlbumFiles(id); // its private photos
    for (const photo of photos) await this.storage.deleteByUrl(photo.image);
    return { deleted: true, photos: photos.length };
  }

  // ---------- Photos ----------

  // Every photo everyone may see; with lang, its title and place in that language
  async findAll(lang?: Lang) {
    const photos = await this.prisma.galleryItem.findMany({
      where: this.publicPhotos,
      orderBy: { createdAt: 'desc' },
    });
    return this.translations.localizePhotos(photos, lang);
  }

  // Admin > Gallery: every photo; private ones with a preview link that works for a few hours
  async adminPhotos() {
    const photos = await this.prisma.galleryItem.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return this.trips.forAdmin(photos);
  }

  async findOne(id: string) {
    const item = await this.prisma.galleryItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException(`Gallery item ${id} not found`);
    return item;
  }

  async create(dto: GalleryItemDto) {
    await this.checkAlbum(dto.albumId);
    const item = await this.prisma.galleryItem.create({ data: dto });
    this.translations.refreshLater('album', dto.albumId); // its title and place
    return item;
  }

  async update(id: string, dto: GalleryItemDto) {
    const old = await this.findOne(id);
    if (old.privateKey) {
      // A private photo: its files belong to its album, so only its title and place change
      if (dto.albumId !== old.albumId) {
        throw new BadRequestException(
          'A private photo cannot be moved to another album: make it public first',
        );
      }
      const item = await this.prisma.galleryItem.update({
        where: { id },
        data: { title: dto.title, location: dto.location },
      });
      this.translations.refreshLater('album', old.albumId);
      return this.trips.forAdmin([item])[0];
    }

    await this.checkAlbum(dto.albumId);
    const item = await this.prisma.galleryItem.update({
      where: { id },
      data: dto,
    });
    // Moved to another album: it is not the old album's cover any more
    if (old.albumId !== dto.albumId) await this.forgetCover(old.albumId, id);
    // The photo was replaced: remove the old file from the bucket
    if (old.image !== dto.image) await this.storage.deleteByUrl(old.image);
    this.translations.refreshLater('album', dto.albumId);
    if (old.albumId !== dto.albumId)
      this.translations.refreshLater('album', old.albumId);
    return item;
  }

  async remove(id: string) {
    const item = await this.findOne(id);
    await this.prisma.galleryItem.delete({ where: { id } });
    await this.forgetCover(item.albumId, id);
    if (item.privateKey) {
      await this.trips.removeFiles(item.albumId, item.privateKey);
    } else {
      await this.storage.deleteByUrl(item.image);
    }
    this.translations.refreshLater('album', item.albumId); // forgets its title's translation
    return { deleted: true };
  }

  // A public photo goes into a public or hybrid album (private albums get their photos
  // through their own upload, which adds our logo)
  private async checkAlbum(albumId: string) {
    const found = await this.prisma.galleryAlbum.findUnique({
      where: { id: albumId },
      select: { id: true, visibility: true },
    });
    if (!found) throw new BadRequestException('Choose an album for the photo');
    if (found.visibility === 'private') {
      throw new BadRequestException(
        'This is a private album: upload its photos on its page, they get our logo',
      );
    }
  }

  // Who sees the album, and its password (as stored: capitals and digits only).
  // Private and hybrid albums need one; a public album keeps it for when it turns private again.
  private access(
    dto: GalleryAlbumDto,
    old?: { visibility: AlbumVisibility; password: string | null },
  ) {
    const visibility = dto.visibility ?? old?.visibility ?? 'public';
    let password = old?.password ?? null;
    if (dto.password !== undefined) {
      password = dto.password?.trim() ? normalizePassword(dto.password) : null;
      if (password !== null && password.length < MIN_PASSWORD) {
        throw new BadRequestException(
          `The album password needs at least ${MIN_PASSWORD} letters or numbers`,
        );
      }
    }
    if (visibility !== 'public' && !password) {
      throw new BadRequestException(
        'Give the album a password: visitors need it to see the private photos',
      );
    }
    return { visibility, password };
  }

  private forgetCover(albumId: string, photoId: string) {
    return this.prisma.galleryAlbum.updateMany({
      where: { id: albumId, coverId: photoId },
      data: { coverId: null },
    });
  }
}

import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { TranslationsService } from '../translations/translations.service';
import { GalleryService } from './gallery.service';
import { TripAlbumsService } from './trip-albums.service';

const setup = () => {
  const galleryAlbum = {
    findMany: jest.fn(),
    findUnique: jest
      .fn()
      .mockResolvedValue({ id: 'a1', visibility: 'public', password: null }),
    create: jest.fn().mockResolvedValue({ id: 'a9' }),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
  };
  const galleryItem = {
    findMany: jest.fn().mockResolvedValue([]),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const storage = { deleteByUrl: jest.fn() };
  const trips = {
    removeFiles: jest.fn(),
    removeAlbumFiles: jest.fn(),
    applyVisibility: jest.fn(),
    forAdmin: jest.fn(<T>(p: T[]) => p),
  };
  const service = new GalleryService(
    { galleryAlbum, galleryItem } as unknown as PrismaService,
    storage as unknown as StorageService,
    {
      refreshLater: jest.fn(),
      localizeAlbum: <T>(a: T) => a,
      localizePhotos: <T>(p: T) => p,
    } as unknown as TranslationsService,
    trips as unknown as TripAlbumsService,
  );
  return { service, galleryAlbum, galleryItem, storage, trips };
};

describe('GalleryService', () => {
  it('lists every album; covers and publicCount come from the photos everyone may see', async () => {
    const { service, galleryAlbum, galleryItem } = setup();
    galleryAlbum.findMany.mockResolvedValue([
      { id: 'a1', coverId: 'p2', _count: { photos: 3 } },
      { id: 'a2', coverId: null, _count: { photos: 1 } },
      { id: 'a3', coverId: null, _count: { photos: 5 } }, // private album
      { id: 'a4', coverId: null, _count: { photos: 0 } },
    ]);
    galleryItem.findMany.mockResolvedValue([
      { id: 'p1', albumId: 'a1', image: 'new.jpg' },
      { id: 'p2', albumId: 'a1', image: 'cover.jpg' },
      { id: 'p3', albumId: 'a2', image: 'kivu.jpg' },
    ]);

    const albums = await service.albums();
    expect(
      albums.map((a) => [a.id, a.cover, a.photoCount, a.publicCount]),
    ).toEqual([
      ['a1', 'cover.jpg', 3, 2],
      ['a2', 'kivu.jpg', 1, 1],
      ['a3', null, 5, 0],
      ['a4', null, 0, 0],
    ]);
    // Private photos, and every photo of a private album, are never sent to the website
    expect(galleryItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { privateKey: null, album: { visibility: { not: 'private' } } },
      }),
    );
  });

  it('refuses a cover from another album', async () => {
    const { service, galleryItem, galleryAlbum } = setup();
    galleryItem.findUnique.mockResolvedValue({ albumId: 'other' });
    await expect(
      service.updateAlbum('a1', { name: 'Gorillas', coverId: 'p9' }),
    ).rejects.toThrow(BadRequestException);
    expect(galleryAlbum.update).not.toHaveBeenCalled();
  });

  it('deletes an album with the files of its photos, private ones too', async () => {
    const { service, galleryAlbum, galleryItem, storage, trips } = setup();
    galleryItem.findMany.mockResolvedValue([
      { image: 'a.jpg' },
      { image: 'b.jpg' },
    ]);
    const result = await service.removeAlbum('a1');
    expect(galleryAlbum.delete).toHaveBeenCalledWith({ where: { id: 'a1' } });
    expect(storage.deleteByUrl.mock.calls).toEqual([['a.jpg'], ['b.jpg']]);
    expect(trips.removeAlbumFiles).toHaveBeenCalledWith('a1');
    expect(result).toEqual({ deleted: true, photos: 2 });
  });

  it('a photo moved to another album stops being the old cover', async () => {
    const { service, galleryItem, galleryAlbum } = setup();
    galleryItem.findUnique.mockResolvedValue({
      id: 'p1',
      albumId: 'a1',
      image: 'x.jpg',
      privateKey: null,
    });
    await service.update('p1', { title: 'T', albumId: 'a2', image: 'x.jpg' });
    expect(galleryAlbum.updateMany).toHaveBeenCalledWith({
      where: { id: 'a1', coverId: 'p1' },
      data: { coverId: null },
    });
  });

  it('needs an existing album for a photo', async () => {
    const { service, galleryAlbum, galleryItem } = setup();
    galleryAlbum.findUnique.mockResolvedValue(null);
    await expect(
      service.create({ title: 'T', albumId: 'nope', image: 'x.jpg' }),
    ).rejects.toThrow('Choose an album');
    expect(galleryItem.create).not.toHaveBeenCalled();
  });

  // ---------- Private, public, hybrid ----------

  it('stores the password in capitals, without spaces or dashes', async () => {
    const { service, galleryAlbum } = setup();
    await service.createAlbum({
      name: 'Smith family',
      visibility: 'hybrid',
      password: 'smith-2026 x',
    });
    expect(galleryAlbum.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          name: 'Smith family',
          description: '',
          visibility: 'hybrid',
          password: 'SMITH2026X',
        },
      }),
    );
  });

  it('a private or hybrid album needs a password of 6 letters or numbers', async () => {
    const { service, galleryAlbum } = setup();
    await expect(
      service.createAlbum({ name: 'A', visibility: 'private' }),
    ).rejects.toThrow('Give the album a password');
    await expect(
      service.createAlbum({
        name: 'A',
        visibility: 'hybrid',
        password: 'ab-12',
      }),
    ).rejects.toThrow('at least 6');
    expect(galleryAlbum.create).not.toHaveBeenCalled();
  });

  it('an edit that leaves them out keeps the visibility and password (e.g. a new cover)', async () => {
    const { service, galleryAlbum, galleryItem, trips } = setup();
    galleryAlbum.findUnique.mockResolvedValue({
      id: 'a1',
      visibility: 'private',
      password: 'K7PQM3XRTW',
    });
    galleryItem.findUnique.mockResolvedValue({ albumId: 'a1' });
    await service.updateAlbum('a1', { name: 'Trip', coverId: 'p1' });
    expect(galleryAlbum.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          name: 'Trip',
          description: '',
          coverId: 'p1',
          visibility: 'private',
          password: 'K7PQM3XRTW',
        },
      }),
    );
    expect(trips.applyVisibility).not.toHaveBeenCalled();
  });

  it('a new visibility moves the photos (private albums: all private, public: all public)', async () => {
    const { service, trips } = setup();
    await service.updateAlbum('a1', {
      name: 'Trip',
      visibility: 'private',
      password: 'SECRET2026',
    });
    expect(trips.applyVisibility).toHaveBeenCalledWith('a1');
  });

  it('public uploads cannot go into a private album', async () => {
    const { service, galleryAlbum, galleryItem } = setup();
    galleryAlbum.findUnique.mockResolvedValue({
      id: 'a1',
      visibility: 'private',
    });
    await expect(
      service.create({ title: 'T', albumId: 'a1', image: 'x.jpg' }),
    ).rejects.toThrow('private album');
    expect(galleryItem.create).not.toHaveBeenCalled();
  });

  it('a private photo stays in its album and its private files are deleted with it', async () => {
    const { service, galleryItem, storage, trips } = setup();
    galleryItem.findUnique.mockResolvedValue({
      id: 'p1',
      albumId: 'a1',
      image: '',
      privateKey: 'k1',
    });
    await expect(
      service.update('p1', { title: 'T', albumId: 'a2', image: '' }),
    ).rejects.toThrow('cannot be moved');

    await service.remove('p1');
    expect(trips.removeFiles).toHaveBeenCalledWith('a1', 'k1');
    expect(storage.deleteByUrl).not.toHaveBeenCalled();
  });
});

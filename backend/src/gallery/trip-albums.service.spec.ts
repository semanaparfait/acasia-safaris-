import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { TranslationsService } from '../translations/translations.service';
import {
  TripAlbumsService,
  newPassword,
  normalizePassword,
} from './trip-albums.service';

const setup = (visibility = 'hybrid', password = 'K7PQM3XRTW') => {
  const galleryAlbum = {
    findUnique: jest.fn().mockResolvedValue({ id: 'a1', visibility, password }),
    findUniqueOrThrow: jest.fn().mockResolvedValue({
      id: 'a1',
      name: 'Smith family',
      description: '',
      visibility,
    }),
  };
  const galleryItem = {
    findMany: jest.fn().mockResolvedValue([
      { id: 'p1', albumId: 'a1', title: 'Day 1', image: '', privateKey: 'k1' },
      {
        id: 'p2',
        albumId: 'a1',
        title: 'Day 2',
        image: 'https://api.test/api/files/gallery/x.jpg',
        privateKey: null,
      },
    ]),
    findUnique: jest.fn(),
    update: jest.fn(),
  };
  const storage = {
    streamPrivate: jest.fn().mockResolvedValue({ stream: 'STREAM' }),
  };
  const jwt = new JwtService({ secret: 'test-secret' });
  const service = new TripAlbumsService(
    { galleryAlbum, galleryItem } as unknown as PrismaService,
    storage as unknown as StorageService,
    jwt,
    {
      localizeAlbum: <T>(a: T) => a,
      localizePhotos: <T>(p: T) => Promise.resolve(p),
      refreshLater: jest.fn(),
    } as unknown as TranslationsService,
    new ConfigService({ PUBLIC_API_URL: 'https://api.test' }),
  );
  return { service, galleryAlbum, galleryItem, storage, jwt };
};

describe('TripAlbumsService', () => {
  it('reads passwords the same way whatever the case, spaces or dashes', () => {
    expect(normalizePassword(' k7pq-m3xr tw ')).toBe('K7PQM3XRTW');
    expect(newPassword()).toMatch(/^[A-HJKMNP-Z2-9]{10}$/);
  });

  it("the album's password opens the whole album: private photos through links with the token", async () => {
    const { service } = setup();
    const { token } = await service.unlock('a1', 'k7pq-m3xrtw');
    const album = await service.album('a1', token);
    const [privatePhoto, publicPhoto] = album.photos;
    expect(privatePhoto.private).toBe(true);
    expect(privatePhoto.preview).toBe(
      `https://api.test/api/gallery/trip/photos/p1/preview?t=${encodeURIComponent(token)}`,
    );
    // A public photo is shown as it is, and downloaded with the logo
    expect(publicPhoto.private).toBe(false);
    expect(publicPhoto.preview).toBe(
      'https://api.test/api/files/gallery/x.jpg',
    );
    expect(publicPhoto.download).toContain('/trip/photos/p2/full?t=');
    expect(album.zip).toContain('/api/gallery/trip/albums/a1/zip?t=');
  });

  it('a wrong password, or a public album, opens nothing', async () => {
    await expect(setup().service.unlock('a1', 'WRONGPASS')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      setup('public').service.unlock('a1', 'K7PQM3XRTW'),
    ).rejects.toThrow(BadRequestException);
  });

  it('a new password makes the old links useless', async () => {
    const { service, galleryAlbum } = setup();
    const { token } = await service.unlock('a1', 'K7PQM3XRTW');
    galleryAlbum.findUnique.mockResolvedValue({
      id: 'a1',
      visibility: 'hybrid',
      password: 'NEWPASS99',
    });
    await expect(service.album('a1', token)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('an album made public closes the old links too', async () => {
    const { service, galleryAlbum } = setup();
    const { token } = await service.unlock('a1', 'K7PQM3XRTW');
    galleryAlbum.findUnique.mockResolvedValue({
      id: 'a1',
      visibility: 'public',
      password: 'K7PQM3XRTW',
    });
    await expect(service.album('a1', token)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("a token opens only its own album's photos", async () => {
    const { service, galleryItem, storage } = setup();
    const { token } = await service.unlock('a1', 'K7PQM3XRTW');
    galleryItem.findUnique.mockResolvedValue({
      id: 'p9',
      albumId: 'other-album',
      privateKey: 'k9',
      title: 'x',
      album: { name: 'Other' },
    });
    await expect(service.photo('p9', 'full', token)).rejects.toThrow(
      ForbiddenException,
    );
    expect(storage.streamPrivate).not.toHaveBeenCalled();
  });

  it('downloads the full size private photo with the logo, named after its title', async () => {
    const { service, galleryItem, storage } = setup();
    const { token } = await service.unlock('a1', 'K7PQM3XRTW');
    galleryItem.findUnique.mockResolvedValue({
      id: 'p1',
      albumId: 'a1',
      privateKey: 'k1',
      title: 'Day 2: Gorillas!',
      album: { name: 'Smith family' },
    });
    const file = await service.photo('p1', 'full', token);
    expect(storage.streamPrivate).toHaveBeenCalledWith(
      'chat',
      'albums/a1/k1/full.jpg',
    );
    expect(file.name).toBe('Day 2 Gorillas.jpg');
  });

  it('refuses tokens made for something else (e.g. an admin login)', async () => {
    const { service, jwt } = setup();
    const session = await jwt.signAsync({
      sub: 'a1',
      v: 1,
      purpose: 'session',
    });
    await expect(service.album('a1', session)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.album('a1', 'garbage')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('only photos of hybrid albums are made private or public one by one', async () => {
    const { service, galleryItem } = setup();
    galleryItem.findUnique.mockResolvedValue({
      id: 'p1',
      albumId: 'a1',
      privateKey: null,
      album: { visibility: 'private' },
    });
    await expect(service.setPrivate('p1', true)).rejects.toThrow('hybrid');
    expect(galleryItem.update).not.toHaveBeenCalled();
  });
});

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Audit } from '../audit/audit.decorator';
import { AdminGuard } from '../common/admin.guard';
import { AlbumPasswordLimit } from '../common/limits';
import { Access } from '../common/permissions';
import { isLang } from '../translations/content';
import {
  PhotoPrivacyDto,
  TripPhotoDto,
  UnlockAlbumDto,
} from './dto/gallery.dto';
import {
  MAX_TRIP_PHOTO,
  TripAlbumsService,
  type PhotoSize,
} from './trip-albums.service';

// Private photos of the Gallery (private and hybrid albums), opened with the album's password.
//   POST /api/gallery/albums/<id>/photos       admin: upload a photo (multipart "file", title?,
//                                              private? "true"/"false" for hybrid albums)
//   PUT  /api/gallery/<photo id>/privacy       admin, hybrid albums: { private: true|false }
//   POST /api/gallery/albums/<id>/unlock       { password } -> { id, token }
//   GET  /api/gallery/trip/albums/<id>?t=<token>[&lang=fr]   the album and its photos
//   GET  /api/gallery/trip/photos/<id>/preview?t=<token>     shown on the page (with the logo)
//   GET  /api/gallery/trip/photos/<id>/full?t=<token>        the download (full size, with the logo)
//   GET  /api/gallery/trip/albums/<id>/zip?t=<token>[&ids=a,b]  every photo (or these) in a zip
// The token is in the address so <img> tags and download links work without a login.
@ApiTags('Gallery')
@Controller('gallery')
export class TripAlbumsController {
  constructor(private trips: TripAlbumsService) {}

  @Post('albums/:id/photos')
  @UseGuards(AdminGuard)
  @Access('gallery')
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @Audit('Added a photo to a private or hybrid album', 'Album')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_TRIP_PHOTO } }),
  )
  addPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: TripPhotoDto,
  ) {
    return this.trips.addPhoto(id, file, {
      title: dto.title,
      private: dto.private !== 'false',
    });
  }

  @Put(':id/privacy')
  @UseGuards(AdminGuard)
  @Access('gallery')
  @ApiBearerAuth()
  @Audit('Made a gallery photo private or public', 'Photo')
  setPrivacy(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PhotoPrivacyDto,
  ) {
    return this.trips.setPrivate(id, dto.private);
  }

  @Post('albums/:id/unlock')
  @HttpCode(200)
  @AlbumPasswordLimit()
  unlock(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UnlockAlbumDto) {
    return this.trips.unlock(id, dto.password);
  }

  @Get('trip/albums/:id')
  @Header('Cache-Control', 'no-store')
  album(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('t') token: string,
    @Query('lang') lang?: string,
  ) {
    return this.trips.album(id, token, isLang(lang) ? lang : undefined);
  }

  // A page of photos loads many at once: no request limit
  @Get('trip/photos/:id/:size')
  @SkipThrottle()
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('size') size: string,
    @Query('t') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const which: PhotoSize = size === 'full' ? 'full' : 'preview';
    const file = await this.trips.photo(id, which, token);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Robots-Tag', 'noindex');
    return new StreamableFile(file.stream, {
      type: 'image/jpeg',
      disposition:
        which === 'full' ? `attachment; filename="${file.name}"` : 'inline',
    });
  }

  @Get('trip/albums/:id/zip')
  @SkipThrottle()
  async zip(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('t') token: string,
    @Query('ids') ids: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const only = ids
      ?.split(',')
      .map((s) => s.trim())
      .filter((s) => /^[0-9a-f-]{36}$/i.test(s));
    const file = await this.trips.zip(id, token, only);
    res.on('close', () => {
      if (!res.writableFinished) file.cancel();
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    return new StreamableFile(file.stream, {
      type: 'application/zip',
      disposition: `attachment; filename="${file.name}"`,
    });
  }
}

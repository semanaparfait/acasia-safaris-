import { Module } from '@nestjs/common';
import { GalleryController } from './gallery.controller';
import { GalleryService } from './gallery.service';
import { TripAlbumsController } from './trip-albums.controller';
import { TripAlbumsService } from './trip-albums.service';

@Module({
  controllers: [GalleryController, TripAlbumsController],
  providers: [GalleryService, TripAlbumsService],
})
export class GalleryModule {}

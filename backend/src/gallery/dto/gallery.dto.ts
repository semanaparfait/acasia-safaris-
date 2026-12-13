import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

// An album of the gallery page
export class GalleryAlbumDto {
  @IsString()
  @IsNotEmpty({ message: 'Give the album a name' })
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  // One of the album's photos, shown on its card. Leave it out = its newest photo.
  @IsOptional()
  @IsUUID()
  coverId?: string;

  // public: everyone sees the photos · private: they need the password · hybrid: some photos
  // public, some private. Left out = unchanged (a new album is public).
  @IsOptional()
  @IsIn(['public', 'private', 'hybrid'])
  visibility?: 'public' | 'private' | 'hybrid';

  // Opens the private photos (needed for private and hybrid albums). Left out = unchanged.
  // Case, spaces and dashes do not count.
  @IsOptional()
  @IsString()
  @MaxLength(40)
  password?: string | null;
}

// A photo, in an album
export class GalleryItemDto {
  @IsString()
  title: string;

  @IsUUID()
  albumId: string;

  @IsOptional()
  @IsString()
  location?: string;

  // URL returned by POST /api/uploads/gallery
  @IsString()
  image: string;
}

// Gallery page: the password of a private or hybrid album
export class UnlockAlbumDto {
  @IsString()
  @IsNotEmpty({ message: 'Type the album password' })
  @MaxLength(60)
  password: string;
}

// A photo upload into a private or hybrid album: its title (else the file name), and for
// hybrid albums whether it is private ("true", the default) or public ("false")
export class TripPhotoDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  private?: 'true' | 'false';
}

// Hybrid albums: make one photo private or public
export class PhotoPrivacyDto {
  @IsBoolean()
  private: boolean;
}

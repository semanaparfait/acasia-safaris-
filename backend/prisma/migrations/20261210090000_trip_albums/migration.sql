-- Private photos in the Gallery: an album is public, private (password) or hybrid
-- (some photos public, some private). Private photos are kept in a private bucket, with our logo.
CREATE TYPE "AlbumVisibility" AS ENUM ('public', 'private', 'hybrid');

ALTER TABLE "GalleryAlbum" ADD COLUMN "visibility" "AlbumVisibility" NOT NULL DEFAULT 'public';
ALTER TABLE "GalleryAlbum" ADD COLUMN "password" TEXT;
ALTER TABLE "GalleryItem" ADD COLUMN "privateKey" TEXT;

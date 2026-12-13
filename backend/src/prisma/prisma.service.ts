import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// One shared database connection for the whole app.
// Inject it in any service:  constructor(private prisma: PrismaService) {}
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    // Never return password hashes or reset codes, unless a query asks for them explicitly with
    //   omit: { passwordHash: false }   (only the login and password reset do that)
    super({
      omit: {
        worker: {
          passwordHash: true,
          tokenVersion: true,
          trustVersion: true,
          resetCodeHash: true,
          resetCodeExpires: true,
          resetAttempts: true,
          loginCodeHash: true,
          loginCodeExpires: true,
          loginAttempts: true,
          failedLogins: true,
          lockedUntil: true,
          replyPinHash: true,
          replyPinAttempts: true,
          replyPinLockedUntil: true,
          translations: true,
        },
        // The lowest bargaining price is for admins only (see PackagesService)
        // Translations are read by TranslationsService only: the website gets the texts already translated
        package: { minPrice: true, translations: true },
        destination: { translations: true },
        trip: { translations: true },
        // A trip album's password: for the admins only (see src/gallery)
        galleryAlbum: { translations: true, password: true },
        booking: { floorAmount: true, accessToken: true },
      },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

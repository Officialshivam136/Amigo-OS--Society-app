import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { LocalStorage } from './local-storage';
import { S3Storage } from './s3-storage';
import { STORAGE } from './storage';
import { StorageController } from './storage.controller';

@Global()
@Module({
  controllers: [StorageController],
  providers: [
    {
      provide: STORAGE,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) =>
        c.STORAGE_DRIVER === 's3' ? new S3Storage(c) : new LocalStorage(c),
    },
  ],
  exports: [STORAGE],
})
export class StorageModule {}

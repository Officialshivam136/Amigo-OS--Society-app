import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PUSH_SENDER, createPushSender } from './push';
import { PushWorker } from './push.worker';

@Global()
@Module({
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsService,
    DevicesService,
    PushWorker,
    {
      provide: PUSH_SENDER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => createPushSender(c),
    },
  ],
  exports: [NotificationsService, PushWorker, PUSH_SENDER],
})
export class NotificationsModule {}

import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { ActivityModule } from './activity/activity.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { ReportsModule } from './reports/reports.module';
import { AuthModule } from './auth/auth.module';
import { ComplaintsModule } from './complaints/complaints.module';
import { NeighbourModule } from './neighbour/neighbour.module';
import { ServicesModule } from './services/services.module';
import { ParkingModule } from './parking/parking.module';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { JobsModule } from './jobs/jobs.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PlatformModule } from './platform/platform.module';
import { RateLimitModule } from './rate-limit/rate-limit.module';
import { SocietiesModule } from './societies/societies.module';
import { StorageModule } from './storage/storage.module';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
        // One request id per request: trusted from the caller only if it is a well-formed UUID.
        genReqId: (req, res) => {
          const incoming = req.headers['x-request-id'];
          const id =
            typeof incoming === 'string' && UUID_RE.test(incoming) ? incoming : randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        // Never log bodies, query strings, cookies or auth headers: they can hold OTPs, tokens and complaint text.
        serializers: {
          req: (req) => ({ id: req.id, method: req.method, url: String(req.url).split('?')[0] }),
          res: (res) => ({ statusCode: res.statusCode }),
        },
        redact: ['req.headers.authorization', 'req.headers.cookie'],
        transport:
          process.env.NODE_ENV === 'development'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
      },
    }),
    ConfigModule,
    DatabaseModule,
    RateLimitModule,
    HealthModule,
    SocietiesModule,
    PlatformModule,
    AuthModule,
    StorageModule,
    NotificationsModule,
    ComplaintsModule,
    ParkingModule,
    ActivityModule,
    AnnouncementsModule,
    ReportsModule,
    NeighbourModule,
    ServicesModule,
    JobsModule,
  ],
})
export class AppModule {}

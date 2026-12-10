import { Module } from '@nestjs/common';
import { ComplaintsModule } from '../complaints/complaints.module';
import { BookingsService } from './bookings.service';
import { ProvidersService } from './providers.service';
import { ServicesController } from './services.controller';

@Module({
  imports: [ComplaintsModule], // for AttachmentsService (storage plumbing only; access rules stay in this module)
  controllers: [ServicesController],
  providers: [BookingsService, ProvidersService],
})
export class ServicesModule {}

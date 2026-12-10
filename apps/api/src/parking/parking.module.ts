import { Module } from '@nestjs/common';
import { ComplaintsModule } from '../complaints/complaints.module';
import { ParkingController } from './parking.controller';
import { ParkingReportsService } from './reports.service';
import { SlotsService } from './slots.service';
import { VehiclesService } from './vehicles.service';

@Module({
  imports: [ComplaintsModule], // for AttachmentsService
  controllers: [ParkingController],
  providers: [VehiclesService, SlotsService, ParkingReportsService],
})
export class ParkingModule {}

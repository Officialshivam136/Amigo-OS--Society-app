import { Module } from '@nestjs/common';
import { ComplaintsModule } from '../complaints/complaints.module';
import { NeighbourHandlersService } from './handlers.service';
import { NeighbourController } from './neighbour.controller';
import { NeighbourService } from './neighbour.service';

@Module({
  imports: [ComplaintsModule], // for AttachmentsService (storage plumbing only; access rules stay in this module)
  controllers: [NeighbourController],
  providers: [NeighbourService, NeighbourHandlersService],
})
export class NeighbourModule {}

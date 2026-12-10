import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { InvitationsService } from './invitations.service';
import { MembershipsService } from './memberships.service';
import { SocietiesController } from './societies.controller';
import { SocietiesService } from './societies.service';
import { StructureService } from './structure.service';

@Module({
  controllers: [SocietiesController, AdminController],
  providers: [SocietiesService, StructureService, InvitationsService, MembershipsService],
  exports: [SocietiesService],
})
export class SocietiesModule {}

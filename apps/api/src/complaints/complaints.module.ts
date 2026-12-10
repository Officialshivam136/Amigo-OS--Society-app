import { Module } from '@nestjs/common';
import { AttachmentsService } from './attachments.service';
import { ComplaintAdminService } from './complaint-admin.service';
import { ComplaintJobsService } from './complaint-jobs.service';
import { ComplaintsController } from './complaints.controller';
import { ComplaintsService } from './complaints.service';

@Module({
  controllers: [ComplaintsController],
  providers: [ComplaintsService, AttachmentsService, ComplaintAdminService, ComplaintJobsService],
  exports: [ComplaintJobsService, AttachmentsService],
})
export class ComplaintsModule {}

import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { EmailSenderService } from './email-sender.service';
import { EmailController } from './email.controller';

@Module({
  providers: [EmailService, EmailSenderService],
  controllers: [EmailController],
  exports: [EmailService, EmailSenderService],
})
export class EmailModule {}

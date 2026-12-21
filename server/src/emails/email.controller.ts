import { Controller, Get } from '@nestjs/common';
import { EmailService } from './email.service';

@Controller('api')
export class EmailController {
  constructor(private readonly emails: EmailService) {}

  // The dummy outbox: every email the system would have sent.
  @Get('outbox')
  outbox() {
    return this.emails.listOutbox();
  }
}

import { Module } from '@nestjs/common';
import { SlotsModule } from '../slots/slots.module';
import { EmailModule } from '../emails/email.module';
import { BookingsService } from './bookings.service';
import { BookingsController } from './bookings.controller';

@Module({
  imports: [SlotsModule, EmailModule],
  providers: [BookingsService],
  controllers: [BookingsController],
  exports: [BookingsService],
})
export class BookingsModule {}

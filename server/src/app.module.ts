import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { SlotsModule } from './slots/slots.module';
import { BookingsModule } from './bookings/bookings.module';
import { ParentsModule } from './parents/parents.module';
import { EmailModule } from './emails/email.module';
import { AppBootstrap } from './app.bootstrap';

@Module({
  imports: [DatabaseModule, SlotsModule, BookingsModule, ParentsModule, EmailModule],
  providers: [AppBootstrap],
})
export class AppModule {}

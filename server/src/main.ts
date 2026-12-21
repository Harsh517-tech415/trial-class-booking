import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { BookingErrorFilter } from './common/booking-error.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableCors();
  // One process serves both the API and the React build, so the app deploys as a single service.
  const clientBuild = process.env.CLIENT_BUILD_DIR ?? path.join(__dirname, '..', '..', '..', 'client', 'build');
  app.useStaticAssets(clientBuild);
  app.useGlobalFilters(new BookingErrorFilter());
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`API running on http://localhost:${port}`);
}

bootstrap();

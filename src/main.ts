import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { PrismaExceptionFilter } from './filters/prisma-exception.filter';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { AppValidationPipe } from './pipes/app-validation.pipe';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: true,
  });
  // JSON bodies up to 1mb (Express' default is 100kb): the company logo is a
  // data URL of up to 500KB (Week 5 Task 7).
  app.useBodyParser('json', { limit: '1mb' });

  // whitelist + forbidNonWhitelisted + transform; errors get code VALIDATION_FAILED
  app.useGlobalPipes(new AppValidationPipe());
  // Order matters: the catch-all filter first, the specific Prisma one last,
  // so Prisma errors reach PrismaExceptionFilter.
  app.useGlobalFilters(new HttpExceptionFilter(), new PrismaExceptionFilter());

  app.enableCors({
    origin: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();

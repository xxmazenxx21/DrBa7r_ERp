import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaExceptionFilter } from './filters/prisma-exception.filter';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { AppValidationPipe } from './pipes/app-validation.pipe';

/**
 * Everything the app needs before listen(), in ONE place (Week 6 Task 2):
 * main.ts calls it for the real server and the e2e tests (test/e2e/app.ts)
 * call it too, so the tests run exactly the system that runs for real.
 */
export function configureApp(app: NestExpressApplication): void {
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
}

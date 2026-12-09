import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { frontendConfig, startFrontendServer } from './frontend-server';
import { assertRealClock } from './utils/clock';

async function bootstrap() {
  // APP_FIXED_NOW (the fixed clock of the e2e tests) outside NODE_ENV=test
  // -> throw: the API refuses to start (src/utils/clock.ts).
  assertRealClock();
  // FRONTEND_DIR set (the Windows install, Week 6 Task 9) -> the frontend's
  // static build on WEB_PORT, a second server separate from the API port.
  // Checked before anything starts (no index.html / a bad port -> throws).
  const frontend = frontendConfig();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: true,
  });
  // body parser, validation pipe, the two filters, CORS (src/app.setup.ts)
  configureApp(app);

  await app.listen(process.env.PORT ?? 3000);
  if (frontend) await startFrontendServer(frontend);
}
void bootstrap();

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { JournalBackfillService } from '../journal/journal-backfill.service';

/**
 * Retroactive journal entries (Week 4 Task 6): writes the entries that old
 * documents / stock movements / opening balances are missing, then exits.
 * Runs on every container start (Dockerfile CMD, after the admin seed) and
 * by hand with `npm run backfill:journal` (after `npm run build`).
 * Safe to run again: it creates nothing that already exists.
 * A source that fails is logged and counted in `failed`; the exit code is
 * still 0 so the API starts. Only a crash (e.g. no database) exits with 1.
 */
async function main() {
  // This short script loads the whole AppModule: no automatic backup timers
  // in it (Week 6 Task 8; the API started right after it takes the backups).
  process.env.BACKUP_AUTO = 'false';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const summary = await app.get(JournalBackfillService).run(); // { created, skipped, failed }
    console.log('journal backfill', summary);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error('journal backfill crashed', error);
  process.exit(1);
});

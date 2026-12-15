/**
 * The big tests of requests.http with ONE command: npm run test:e2e.
 * ONE file, so Jest runs the steps in order on the same data:
 * week2 -> week3 -> ... -> week11 (W2-0 ... W5-24, 103 requests, then the
 * Week 6, Week 7, Week 8, Week 9, Week 10 and Week 11 steps added task by task), on the
 * empty database that test/e2e/global-setup.ts makes, with the fixed clock
 * of test/e2e/env.ts (2026-12-07 10:00 Cairo).
 * The first failing step is the real one; the ones after it usually fail
 * because of it.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Api, createApp } from './app';
import { setApi } from './context';
import { week2 } from './steps/week2';
import { week3 } from './steps/week3';
import { week4 } from './steps/week4';
import { week5 } from './steps/week5';
import { week6 } from './steps/week6';
import { week7 } from './steps/week7';
import { week8 } from './steps/week8';
import { week9 } from './steps/week9';
import { week10 } from './steps/week10';
import { week11 } from './steps/week11';

describe('The big tests of requests.http', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp();
    setApi(new Api(app.getHttpServer()));
  });

  afterAll(async () => {
    await app.close();
  });

  describe('WEEK 2 - THE BIG TEST', week2);
  describe('WEEK 3 - THE BIG TEST', week3);
  describe('WEEK 4 - THE BIG TEST', week4);
  describe('WEEK 5 - THE BIG TEST', week5);
  describe('WEEK 6 - THE BIG TEST', week6);
  describe('WEEK 7 - THE BIG TEST', week7);
  describe('WEEK 8 - THE BIG TEST', week8);
  describe('WEEK 9 - THE BIG TEST', week9);
  describe('WEEK 10 - THE BIG TEST', week10);
  describe('WEEK 11 - THE BIG TEST', week11);
});

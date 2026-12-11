/**
 * The app of the e2e tests: the REAL AppModule, set up by the same
 * configureApp() as main.ts (body parser, validation pipe, the two filters,
 * CORS), so the tests talk to exactly the system that runs for real, only
 * without listen() (supertest calls it in memory).
 */
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { join } from 'node:path';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

export async function createApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: true,
    logger: ['error', 'warn'],
  });
  configureApp(app);
  await app.init();
  return app;
}

/**
 * A JSON value of an answer, read with plain property access:
 * `res.body.data.lines[0].id`. (A typed stand-in for `any`, so lint stays
 * strict; use `list()` for arrays and `id()` for an id you keep.)
 */
export interface Json {
  [key: string]: Json;
}

/** One answer: the status and the JSON body. */
export interface Answer {
  status: number;
  body: Json;
}

/** The import files of Week 5 (made by scripts/make-import-fixtures.ts). */
export const FIXTURES = join(__dirname, '..', 'fixtures', 'week5');

/** An answer that is a file, not JSON (Week 8: the product image). */
export interface FileAnswer {
  status: number;
  headers: Record<string, string>;
  bytes: Buffer;
}

/**
 * The requests of requests.http, with a token: api.post(path, body, token).
 * Every call returns { status, body } and never throws on a 4xx / 5xx.
 */
export class Api {
  constructor(private readonly server: App) {}

  private async send(
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    token?: string,
    body?: object,
  ): Promise<Answer> {
    let req = request(this.server)[method](path);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    const res = body === undefined ? await req : await req.send(body);
    return { status: res.status, body: res.body as Json };
  }

  get(path: string, token?: string) {
    return this.send('get', path, token);
  }
  post(path: string, body?: object, token?: string) {
    return this.send('post', path, token, body);
  }
  patch(path: string, body: object, token?: string) {
    return this.send('patch', path, token, body);
  }
  put(path: string, body: object, token?: string) {
    return this.send('put', path, token, body);
  }
  delete(path: string, token?: string) {
    return this.send('delete', path, token);
  }

  /** multipart/form-data: field "file" = test/fixtures/week5/<file>, plus text fields. */
  async upload(
    path: string,
    file: string,
    token: string,
    fields: Record<string, string> = {},
  ): Promise<Answer> {
    let req = request(this.server)
      .post(path)
      .set('Authorization', `Bearer ${token}`);
    for (const [name, value] of Object.entries(fields)) {
      req = req.field(name, value);
    }
    const res = await req.attach('file', join(FIXTURES, file), {
      filename: file,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    return { status: res.status, body: res.body as Json };
  }

  /** multipart/form-data: field "file" = these bytes under this name (Week 8: the product image). */
  async uploadBytes(
    path: string,
    bytes: Buffer,
    filename: string,
    contentType: string,
    token: string,
  ): Promise<Answer> {
    const res = await request(this.server)
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', bytes, { filename, contentType });
    return { status: res.status, body: res.body as Json };
  }

  /** GET of a file: the raw bytes of the answer + its headers. */
  async getFile(
    path: string,
    token: string,
    headers: Record<string, string> = {},
  ): Promise<FileAnswer> {
    const res = await request(this.server)
      .get(path)
      .set('Authorization', `Bearer ${token}`)
      .set(headers)
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => done(null, Buffer.concat(chunks)));
      });
    return {
      status: res.status,
      headers: res.headers as unknown as Record<string, string>,
      bytes: res.body as Buffer,
    };
  }
}

/**
 * The status first; on a mismatch Jest prints the whole body too, so the
 * failing step says why (e.g. the error message of a 400).
 */
export function expectStatus(res: Answer, status: number): void {
  expect({ status: res.status, body: res.body }).toMatchObject({ status });
}

/** An error answer: status + code (+ field, + message when given). */
export function expectError(
  res: Answer,
  status: number,
  code: string,
  field?: string | null,
  message?: string,
): void {
  expectStatus(res, status);
  expect(res.body.code).toBe(code);
  if (field !== undefined) expect(res.body.field).toBe(field);
  if (message !== undefined) expect(res.body.message).toBe(message);
}

/** An array of the body (e.g. list(res.body.data.movements)). */
export function list(value: Json): Json[] {
  expect(Array.isArray(value)).toBe(true);
  return value as unknown as Json[];
}

/** An id / token / code to keep in the context: must be a non-empty string. */
export function id(value: Json): string {
  expect(typeof value).toBe('string');
  expect(value as unknown as string).not.toBe('');
  return value as unknown as string;
}

/**
 * A read-only check inside a step (it changes nothing): the item card of a
 * product in a warehouse, to check the stock a comment states ("Maadi 158").
 */
export async function itemCard(
  api: Api,
  productId: string,
  warehouseId: string,
  token: string,
): Promise<Json> {
  const res = await api.get(
    `/stock-movements/item-card?productId=${productId}&warehouseId=${warehouseId}`,
    token,
  );
  expectStatus(res, 200);
  return res.body.data;
}

/** The newest movement of an item card. */
export function lastMovement(card: Json): Json {
  const movements = list(card.movements);
  return movements[movements.length - 1];
}

/**
 * A read-only check: the (not deleted) journal entries of a document code,
 * oldest first, with their lines (GET /journal-entries/:id).
 */
export async function entriesOf(
  api: Api,
  sourceCode: string,
  token: string,
): Promise<Json[]> {
  const res = await api.get(
    `/journal-entries?sourceCode=${sourceCode}&pageSize=100`,
    token,
  );
  expectStatus(res, 200);
  const out: Json[] = [];
  for (const item of list(res.body.data.items)) {
    const one = await api.get(`/journal-entries/${id(item.id)}`, token);
    expectStatus(one, 200);
    out.push(one.body.data);
  }
  return out.sort((a, b) => text(a.code).localeCompare(text(b.code)));
}

/**
 * The lines of an entry in a short form, to compare with a comment:
 * "1101 Dr 300" / "1103 Cr 300" (amounts as the API sends them).
 */
export function entryLines(entry: Json): string[] {
  return list(entry.lines).map((l) => {
    const debit = text(l.debit);
    return Number(debit) > 0
      ? `${text(l.account.code)} Dr ${debit}`
      : `${text(l.account.code)} Cr ${text(l.credit)}`;
  });
}

/** A value of the body as text: a string as it is, anything else as JSON. */
export function text(value: Json | null | undefined): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

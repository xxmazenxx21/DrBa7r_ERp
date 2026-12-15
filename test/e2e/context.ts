/**
 * What the steps keep between requests: the api (set once in beforeAll of
 * big-test.e2e-spec.ts) and ONE object with the ids and tokens, named like
 * the requests.http variables (@name w2brush -> ctx.w2brush = its data.id,
 * @w5token -> ctx.w5token ...). A name ending in "Line" is the id of the
 * first line of that response (w2post.response.body.$.data.lines[0].id ->
 * ctx.w2postLine).
 */
import type { Api, Json } from './app';

export interface Context {
  // WEEK 2 - THE BIG TEST
  w2token: string;
  w2egp: string;
  w2branch: string;
  w2warehouse: string;
  w2category: string;
  w2piece: string;
  w2carton: string;
  w2brush: string;
  w2brushCode: string; // its PRD-... code (W5-16's message)
  w2supplier: string;
  w2cartonUnit: string;
  w2stock: string;
  w2quotation: string;
  w2invoiceId: string;
  w2postLine: string;
  w2return: string;
  // WEEK 3 - THE BIG TEST
  w3token: string;
  w3nasrBranch: string;
  w3nasr: string;
  w3customer: string;
  w3quotation: string;
  w3invoiceId: string;
  w3postLine: string;
  w3bigInvoice: string;
  w3return: string;
  w3transfer: string;
  w3count: string;
  w3countLine: string;
  // WEEK 4 - THE BIG TEST
  w4token: string;
  w4capital: string;
  w4rv: string;
  w4pvSupplier: string;
  w4pvExpense: string;
  w4invoice: string;
  // WEEK 5 - THE BIG TEST
  w5token: string;
  w5monaUser: string; // the user id of W5-3 (@name w5mona in requests.http)
  w5karimUser: string;
  w5karim: string; // karim's token
  w5mona: string; // mona's token
  w5invoice: string;
  // WEEK 6 - THE BIG TEST
  w6token: string;
  w6saraUser: string; // the user id of W6-2 (@name w6saraUser)
  w6sara: string; // sara's token (بياع, Nasr City)
  w6mona: string; // mona's token again (W6-11, محاسب: reports.accounts)
  // WEEK 7 - THE BIG TEST
  w7token: string;
  w7driver: string; // سعيد محمود (W7-1), the van's driver, Maadi
  w7vehicle: string; // the van "ن ص ر 1234" (W7-2)
  w7warehouse: string; // its warehouse "عربية ن ص ر 1234"
  w7custody: string; // its custody account 110601 "عهدة عربية ن ص ر 1234"
  w7pv: string; // the morning custody PV-2026-000003 (W7-5)
  w7fuel: string; // the fuel expense VX-2026-000001 (W7-6)
  w7workshop: string; // the supplier ورشة الأمانة (W7-7)
  w7maintenance: string; // the oil change VX-2026-000002 (W7-8)
  w7day: string; // the vehicle day VD-2026-000001 (W7-10)
  w7paste: string; // the product معجون نعناع of W5-19 (its barcode 6221000000031)
  w7load: string; // the loading transfer ST-2026-000002 (W7-11)
  w7customer: string; // سوبر ماركت النور (W7-12)
  w7vanInvoice: string; // the van sale SI-2026-000005 (W7-13)
  w7rv: string; // the collection RV-2026-000002 (W7-14)
  w7fuel2: string; // the second fuel VX-2026-000003 (W7-16)
  w7count: string; // the van's count SC-2026-000002 (W7-17)
  w7unload: string; // the unloading transfer ST-2026-000003 (W7-18)
  w7repay: string; // سعيد pays back, RV-2026-000003 (W7-24)
  // WEEK 8 - THE BIG TEST
  w8token: string;
  w8bank: string; // the account بنك مصر 110201 (W8-2)
  w8ct1: string; // the deposit CT-2026-000001 (W8-3)
  w8ct2: string; // the withdrawal CT-2026-000002 (W8-4)
  w8electric: string; // the product فرشة كهربائية, 12 months of warranty (W8-5)
  w8si6: string; // its sale to النور, SI-2026-000006 (W8-7)
  w8si6line: string; // the line of SI-2026-000006
  w8mo1: string; // in warranty, MO-2026-000001 (W8-8)
  w8fee: string; // the service أجرة صيانة (W8-12)
  w8mo2: string; // out of warranty, MO-2026-000002 (W8-13)
  w8si7: string; // its charge invoice SI-2026-000007 (W8-14)
  w8sr2: string; // the damaged return SR-2026-000002 (W8-16)
  w8damaged: string; // the damaged warehouse «تالف - فرع المعادي» (W8-16)
  w8sw1: string; // the scrap note SW-2026-000001 (W8-17)
  w8sw2: string; // the scrap note SW-2026-000002 (W8-18)
  // WEEK 9 - THE BIG TEST
  w9token: string;
  w9vatBefore: Json; // the whole VAT report of 2026-12-07 before Week 9 (W9-0; W9-10 compares with it)
  w9customer: string; // صيدلية الأمل (W9-2)
  w9sq: string; // the quotation SQ-2026-000002 (W9-3)
  w9si8: string; // its invoice SI-2026-000008 (W9-4)
  w9si8lines: string[]; // its 4 line ids: brush, paste, electric, fee (W9-4)
  w9sr3: string; // the return SR-2026-000003 (W9-5)
  w9supplier: string; // شركة النيل للأدوات (W9-7)
  w9pi2: string; // the purchase invoice PI-2026-000002 (W9-7)
  w9pi2lines: string[]; // its 2 line ids: paste, electric (W9-7)
  // WEEK 10 - THE BIG TEST
  w10token: string;
  w10shipper: string; // شركة السريع للشحن (W10-1)
  w10lc1: string; // the shipping LC-2026-000001 on PI-2026-000002 (W10-2)
  w10si10: string; // the sale SI-2026-000010 to الأمل (W10-4)
  w10lc2: string; // the customs + clearance LC-2026-000002 on PI-2026-000002 (W10-5)
  // WEEK 11 - THE BIG TEST
  w11token: string;
  w11ahmed: string; // أحمد سمير, Maadi, 3000 + 300, insurance 250 (W11-1)
  w11kareem: string; // كريم عادل, Maadi, hired 2026-11-16, 2400 (W11-1)
  w11auditor: string; // token of "auditor": audit.view only (W11-1, deleted in W11-6)
  w11auditUser: string;
  w11auditRole: string;
  w11advance: string; // EA-2026-000001, أحمد 1500, 500 a month (W11-2)
  w11py1: string; // the payroll PY-2026-000001 of Maadi, 2026-11 (W11-5)
  w11py2: string; // its replacement after the cancel, PY-2026-000002 (W11-10)
}

export const ctx = {} as Context;

let current: Api | undefined;

/** Called once by big-test.e2e-spec.ts after the app is up. */
export function setApi(api: Api): void {
  current = api;
}

/** The api of the running test app. */
export function api(): Api {
  if (!current) throw new Error('The e2e app is not started (setApi)');
  return current;
}

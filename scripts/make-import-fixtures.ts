/**
 * Writes the three Excel files of the Week 5 import test (Week 5 Task 9,
 * section 4 of the Tasks PDF, W5-18 ... W5-20):
 *   test/fixtures/week5/products-bad.xlsx  (row 3: the category "معجون" does not exist)
 *   test/fixtures/week5/products.xlsx      (the same 3 products, all valid)
 *   test/fixtures/week5/opening-stock.xlsx (their opening stock, by barcode)
 * Run: npx ts-node scripts/make-import-fixtures.ts
 */
import * as ExcelJS from 'exceljs';
import * as path from 'path';

const DIR = path.join(__dirname, '..', 'test', 'fixtures', 'week5');

async function write(file: string, headers: string[], rows: (string | number)[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('البيانات', { views: [{ rightToLeft: true }] });
  sheet.addRow(headers).font = { bold: true };
  for (const row of rows) sheet.addRow(row);
  await workbook.xlsx.writeFile(path.join(DIR, file));
  console.log(`wrote ${file}: ${rows.length} rows`);
}

const PRODUCT_HEADERS = [
  'الاسم',
  'الباركود',
  'المجموعة',
  'الوحدة الأساسية',
  'النوع',
  'سعر القطاعي',
  'سعر الجملة',
  'سعر جملة الجملة',
];
const product = (name: string, barcode: string, category: string, prices: number[]) => [
  name,
  barcode, // text: a barcode is not a number
  category,
  'قطعة',
  'مخزني',
  ...prices,
];

async function main() {
  await write('products-bad.xlsx', PRODUCT_HEADERS, [
    product('معجون نعناع', '6221000000031', 'أدوات العناية', [35, 32, 30]),
    product('فرشة أطفال', '6221000000048', 'معجون', [12, 11, 10]), // no such category
    product('خيط أسنان', '6221000000055', 'أدوات العناية', [22, 20, 18]),
  ]);
  await write('products.xlsx', PRODUCT_HEADERS, [
    product('معجون نعناع', '6221000000031', 'أدوات العناية', [35, 32, 30]),
    product('فرشة أطفال', '6221000000048', 'أدوات العناية', [12, 11, 10]),
    product('خيط أسنان', '6221000000055', 'أدوات العناية', [22, 20, 18]),
  ]);
  // 40 × 25 + 60 × 8 + 30 × 15 = 1,000 + 480 + 450 = 1,930
  await write('opening-stock.xlsx', ['كود الصنف أو الباركود', 'الكمية', 'تكلفة القطعة'], [
    ['6221000000031', 40, 25],
    ['6221000000048', 60, 8],
    ['6221000000055', 30, 15],
  ]);
}

void main();

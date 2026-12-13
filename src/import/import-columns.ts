/**
 * The 4 Excel import types (Week 5 Task 9) and their columns. The Arabic
 * header is the column's name in the sheet "البيانات" (exactly, a trailing
 * "*" is tolerated; the order of the columns doesn't matter). The same list
 * builds the template, reads the file and labels the errors.
 */
export const IMPORT_TYPES = [
  'products',
  'customers',
  'suppliers',
  'opening-stock',
] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];

export const isImportType = (type: string): type is ImportType =>
  (IMPORT_TYPES as readonly string[]).includes(type);

export interface ImportColumn {
  header: string; // the Arabic header (= "column" of a row error)
  key: string; // the key of the row object
  required: boolean;
  text: boolean; // read as text (barcode, phone...): the template formats the column as text
  rule: string; // for the sheet "تعليمات"
  example: string | number;
}

const col = (
  header: string,
  key: string,
  required: boolean,
  text: boolean,
  rule: string,
  example: string | number,
): ImportColumn => ({ header, key, required, text, rule, example });

export const IMPORT_COLUMNS: Record<ImportType, ImportColumn[]> = {
  products: [
    col('الاسم', 'name', true, true, 'نص', 'معجون نعناع'),
    col(
      'الباركود',
      'barcode',
      false,
      true,
      'نص؛ ميتكررش مع أي صنف أو وحدة صنف (ولا في الملف)',
      '6221000000031',
    ),
    col(
      'المجموعة',
      'category',
      true,
      true,
      'اسم مجموعة موجودة (من شاشة المجموعات)',
      'أدوات العناية',
    ),
    col(
      'الوحدة الأساسية',
      'primaryUnit',
      true,
      true,
      'اسم وحدة موجودة (من شاشة الوحدات)',
      'قطعة',
    ),
    col(
      'النوع',
      'itemType',
      false,
      true,
      'مخزني أو خدمي (الافتراضي مخزني)',
      'مخزني',
    ),
    col(
      'سعر القطاعي',
      'retailPrice',
      true,
      false,
      'رقم ≥ 0، لحد 4 أرقام عشرية',
      35,
    ),
    col(
      'سعر الجملة',
      'wholesalePrice',
      true,
      false,
      'رقم ≥ 0، لحد 4 أرقام عشرية',
      32,
    ),
    col(
      'سعر جملة الجملة',
      'bulkWholesalePrice',
      true,
      false,
      'رقم ≥ 0، لحد 4 أرقام عشرية',
      30,
    ),
    col('حد الطلب', 'reorderLimit', false, false, 'رقم ≥ 0 (الافتراضي 0)', 10),
    col(
      'له صلاحية',
      'hasExpiryDate',
      false,
      true,
      'نعم أو لا (الافتراضي لا)',
      'لا',
    ),
    col(
      'وحدة إضافية',
      'extraUnit',
      false,
      true,
      'اسم وحدة موجودة غير الوحدة الأساسية (مثلًا كرتونة)',
      'كرتونة',
    ),
    col(
      'معامل الوحدة الإضافية',
      'extraFactor',
      false,
      false,
      'كام وحدة أساسية في الوحدة الإضافية (رقم > 0)؛ إجباري لو فيه وحدة إضافية',
      12,
    ),
    col(
      'باركود الوحدة الإضافية',
      'extraBarcode',
      false,
      true,
      'نص؛ ميتكررش مع أي صنف أو وحدة صنف (ولا في الملف)',
      '6221000000038',
    ),
    col('نوع كود المصلحة', 'etaCodeType', false, true, 'GS1 أو EGS', 'EGS'),
    col(
      'كود الصنف عند المصلحة',
      'etaItemCode',
      false,
      true,
      'نص لحد 100 حرف',
      'EG-123-456',
    ),
    // Week 9 Task 1: optional, the LAST column (an old file without it still works)
    col(
      'الضريبة %',
      'taxPercent',
      false,
      false,
      'رقم من 0 لـ 100، لحد رقمين عشريين (فاضي = 0، يعني معفي)',
      14,
    ),
  ],
  customers: [
    col('الاسم', 'name', true, true, 'نص', 'صيدلية النور'),
    col('التليفون', 'phone', false, true, 'نص', '01001234567'),
    col('العنوان', 'address', false, true, 'نص', 'المعادي - شارع 9'),
    col('الرقم الضريبي', 'taxNumber', false, true, 'نص', '300123456'),
    col('السجل التجاري', 'commercialRecord', false, true, 'نص', '12345'),
    col(
      'الحد الائتماني',
      'creditLimit',
      false,
      false,
      'رقم ≥ 0، لحد رقمين عشريين (0 = مفيش حد)',
      5000,
    ),
    col(
      'الرصيد الافتتاحي',
      'openingBalance',
      false,
      false,
      'رقم، ممكن سالب (+ العميل عليه لنا، − لينا عليه)، لحد رقمين عشريين',
      1500,
    ),
    col(
      'نوع العميل',
      'customerType',
      false,
      true,
      'شركة أو فرد أو أجنبي',
      'شركة',
    ),
    col('الرقم القومي', 'nationalId', false, true, '14 رقم', '29901011234567'),
  ],
  suppliers: [
    col('الاسم', 'name', true, true, 'نص', 'شركة الأمل للتوريدات'),
    col('الرقم الضريبي', 'taxNumber', false, true, 'نص', '200987654'),
    col('الشخص المسؤول', 'contactPerson', false, true, 'نص', 'أحمد علي'),
    col('التليفون', 'phone', false, true, 'نص', '01112223334'),
    col('الإيميل', 'email', false, true, 'إيميل صحيح', 'sales@alamal.com'),
    col(
      'الرصيد الافتتاحي',
      'openingBalance',
      false,
      false,
      'رقم، ممكن سالب (+ لينا عليه للمورد، − المورد عليه لنا)، لحد رقمين عشريين',
      2000,
    ),
  ],
  'opening-stock': [
    col(
      'كود الصنف أو الباركود',
      'product',
      true,
      true,
      'كود الصنف (PRD-...) أو باركود الصنف نفسه؛ الصنف مرة واحدة في الملف ومالوش رصيد في المخزن ده',
      '6221000000031',
    ),
    col(
      'الكمية',
      'quantity',
      true,
      false,
      'رقم ≥ 0 بالوحدة الأساسية، لحد 4 أرقام عشرية',
      40,
    ),
    col(
      'تكلفة القطعة',
      'costPrice',
      true,
      false,
      'تكلفة الوحدة الأساسية، رقم ≥ 0، لحد 4 أرقام عشرية',
      25,
    ),
  ],
};

/** Name of the data sheet and of the instructions sheet. */
export const DATA_SHEET = 'البيانات';
export const HELP_SHEET = 'تعليمات';

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_ROWS = 5000;

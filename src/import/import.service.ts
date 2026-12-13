import {
  BadRequestException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, ItemType } from '../../generated/prisma/enums.js';
import { AuditService } from '../audit/audit.service';
import { assertNotDamaged } from '../inventory/damaged-warehouse';
import type { AuthUser } from '../guards/auth.guard';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import type { ErrorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { assertWarehouseInScope } from '../utils/permissions/branch-scope';
import { assertBarcodeFree } from '../utils/unique/barcode';
import { ProductsService } from '../products/products.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { CustomerService } from '../customer/customer.service';
import { SupplierService } from '../supplier/supplier.service';
import { ProductInventoryService } from '../product-inventory/product-inventory.service';
import { StockService } from '../stock/stock.service';
import { CreateProductDto } from '../products/dto/create-product.dto';
import { CreateProductUnitDto } from '../product-units/dto/create-product-unit.dto';
import { CreateCustomerDto } from '../customer/dto/create-customer.dto';
import { CreateSupplierDto } from '../supplier/dto/create-supplier.dto';
import { CreateProductInventoryDto } from '../product-inventory/dto/create-product-inventory.dto';
import {
  DATA_SHEET,
  HELP_SHEET,
  IMPORT_COLUMNS,
  ImportColumn,
  ImportType,
  MAX_ROWS,
  XLSX_MIME,
  isImportType,
} from './import-columns';

type Db = Prisma.TransactionClient | PrismaService;
type Cell = string | number | boolean | undefined;

/** One data row of the sheet: its Excel row number + value per column key. */
interface SheetRow {
  row: number;
  values: Record<string, Cell>;
}

/** One problem of a row: row = Excel row (data starts at 2), column = the Arabic header. */
export interface RowError {
  row: number;
  column: string | null;
  code: ErrorCode;
  message: string;
}

/** A row that passed every check, ready for the service's createWith / openWith. */
type Prepared =
  | {
      kind: 'product';
      row: number;
      dto: CreateProductDto;
      unit?: CreateProductUnitDto;
    }
  | { kind: 'customer'; row: number; dto: CreateCustomerDto }
  | { kind: 'supplier'; row: number; dto: CreateSupplierDto }
  | {
      kind: 'opening';
      row: number;
      dto: CreateProductInventoryDto;
      warehouseId: string;
    };

interface Checked {
  total: number;
  prepared: Prepared[];
  errors: RowError[];
}

/** The Prisma model of each type (entityType of the IMPORT audit line). */
const ENTITY: Record<ImportType, string> = {
  products: 'Product',
  customers: 'Customer',
  suppliers: 'Supplier',
  'opening-stock': 'ProductInventory',
};

/** The DTO property -> the column key, to label the errors of a row. */
const PRODUCT_FIELDS: Record<string, string> = {
  name: 'name',
  barcode: 'barcode',
  categoryId: 'category',
  primaryItemUnitId: 'primaryUnit',
  itemType: 'itemType',
  retailPrice: 'retailPrice',
  wholesalePrice: 'wholesalePrice',
  bulkWholesalePrice: 'bulkWholesalePrice',
  reorderLimit: 'reorderLimit',
  hasExpiryDate: 'hasExpiryDate',
  etaCodeType: 'etaCodeType',
  etaItemCode: 'etaItemCode',
  taxPercent: 'taxPercent',
};
const UNIT_FIELDS: Record<string, string> = {
  itemUnitId: 'extraUnit',
  factor: 'extraFactor',
  barcode: 'extraBarcode',
};
const OPENING_FIELDS: Record<string, string> = {
  productId: 'product',
  quantity: 'quantity',
  costPrice: 'costPrice',
};

const ITEM_TYPES: Record<string, ItemType> = {
  مخزني: ItemType.STOCK,
  خدمي: ItemType.SERVICE,
};
const YES_NO: Record<string, boolean> = { نعم: true, لا: false };
const CUSTOMER_TYPES: Record<string, string> = {
  شركة: 'BUSINESS',
  فرد: 'PERSON',
  أجنبي: 'FOREIGNER',
};

/** 400 on the file itself (wrong type, too many rows, bad headers ...): nothing is checked further. */
const fileError = (message: string, code: ErrorCode = ErrorCode.BAD_REQUEST) =>
  new BadRequestException(errorBody(400, message, code, 'file'));

/** An exceljs cell value -> a trimmed string / number / boolean, empty -> undefined. */
function cellOf(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ('richText' in value) {
    return cellOf(value.richText.map((part) => part.text).join(''));
  }
  if ('result' in value) return cellOf(value.result); // a formula
  if ('text' in value) return cellOf(value.text); // a hyperlink
  if ('error' in value) return String(value.error);
  return undefined;
}

/** A text column: numbers typed in Excel (a barcode, a phone) become their digits. */
const asText = (cell: Cell): string | undefined =>
  cell === undefined ? undefined : String(cell);

/**
 * Excel import (Week 5 Task 9, decision 17, rule 6). Every row becomes the
 * DTO of its screen and goes through the SAME service function as the screen
 * (createWith / openWith); the import only adds what a file needs: names
 * instead of ids, duplicates inside the file, the row / column of every
 * error, and ONE transaction for the whole file.
 */
@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly products: ProductsService,
    private readonly productUnits: ProductUnitsService,
    private readonly customers: CustomerService,
    private readonly suppliers: SupplierService,
    private readonly productInventory: ProductInventoryService,
    private readonly stock: StockService,
  ) {}

  /** GET /import/templates/:type: sheet "البيانات" (headers) + sheet "تعليمات". */
  async template(type: string): Promise<Buffer> {
    const columns = this.columnsOf(type);
    const workbook = new ExcelJS.Workbook();
    const data = workbook.addWorksheet(DATA_SHEET, {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
    });
    data.columns = columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: Math.max(14, c.header.length + 6),
      // text columns stay text in Excel (a barcode / phone keeps its digits and leading 0)
      style: c.text ? { numFmt: '@' } : {},
    }));
    data.getRow(1).font = { bold: true };

    const help = workbook.addWorksheet(HELP_SHEET, {
      views: [{ rightToLeft: true }],
    });
    help.columns = [
      { header: 'العمود', key: 'header', width: 26 },
      { header: 'إجباري', key: 'required', width: 10 },
      { header: 'القاعدة', key: 'rule', width: 70 },
      { header: 'مثال', key: 'example', width: 24 },
    ];
    help.getRow(1).font = { bold: true };
    for (const c of columns) {
      help.addRow({
        header: c.header,
        required: c.required ? 'نعم' : 'لا',
        rule: c.rule,
        example: c.example,
      });
    }
    help.addRow([]);
    help.addRow([
      'اكتب البيانات في شيت «البيانات» من الصف 2؛ الصف الأول = العناوين زي ما هي (الترتيب مش مهم).',
    ]);
    help.addRow([
      `لحد ${MAX_ROWS} صف و 5MB. ارفع الملف الأول بـ dryRun=true (معاينة)، صلّح الأخطاء، وبعدين استورده.`,
    ]);
    help.addRow([]);
    help.addRow(['صف مثال:']).font = { bold: true };
    help.addRow(columns.map((c) => c.header)).font = { bold: true };
    help.addRow(columns.map((c) => c.example));

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  /**
   * POST /import/:type. dryRun: every check with reads only -> { ok, total,
   * valid, errors }. Otherwise ONE transaction: every check again, then every
   * row through its service function, then ONE IMPORT audit line; any error
   * -> 400 and nothing is saved.
   */
  async run(
    type: string,
    file: Express.Multer.File | undefined,
    warehouseId: string | undefined,
    dryRun: boolean,
    user: AuthUser,
  ) {
    const columns = this.columnsOf(type);
    const importType = type as ImportType;
    const rows = await this.readFile(file, columns);
    const warehouse =
      importType === 'opening-stock'
        ? await this.checkWarehouse(this.prisma, warehouseId, user)
        : null;

    if (dryRun) {
      const checked = await this.check(
        this.prisma,
        importType,
        rows,
        columns,
        warehouse?.id,
      );
      return ok('Import file checked successfully', {
        ok: checked.errors.length === 0,
        total: checked.total,
        valid: checked.total - new Set(checked.errors.map((e) => e.row)).size,
        errors: checked.errors,
      });
    }

    const created = await this.prisma.$transaction(
      async (tx) => {
        if (warehouse) await this.checkWarehouse(tx, warehouse.id, user);
        const checked = await this.check(
          tx,
          importType,
          rows,
          columns,
          warehouse?.id,
        );
        if (checked.errors.length) throw this.hasErrors(checked.errors.length);
        for (const item of checked.prepared) {
          await this.write(tx, item, columns, user);
        }
        await this.audit.log(tx, {
          user,
          action: AuditAction.IMPORT,
          entityType: ENTITY[importType],
          entityId: warehouse?.id ?? null,
          entityCode: warehouse?.name ?? null,
          branchId: warehouse?.branchId ?? null,
          changes: { rows: checked.prepared.length },
        });
        return checked.prepared.length;
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    return ok('Import completed successfully', { type, created });
  }

  // ---------------------------------------------------------------- the file

  private columnsOf(type: string): ImportColumn[] {
    if (!isImportType(type)) {
      throw new NotFoundException(`Import type ${type} not found`);
    }
    return IMPORT_COLUMNS[type];
  }

  /** The file checks + the rows of the sheet "البيانات" (empty rows skipped). */
  private async readFile(
    file: Express.Multer.File | undefined,
    columns: ImportColumn[],
  ): Promise<SheetRow[]> {
    if (!file) throw fileError('file is required', ErrorCode.VALIDATION_FAILED);
    const isXlsxName = file.originalname.toLowerCase().endsWith('.xlsx');
    // some browsers send a generic type for .xlsx: the extension and the content decide then
    const isXlsxType = [XLSX_MIME, 'application/octet-stream'].includes(
      file.mimetype,
    );
    if (!isXlsxName || !isXlsxType) {
      throw fileError('The file must be an Excel .xlsx file');
    }
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file.buffer as unknown as ArrayBuffer);
    } catch {
      throw fileError('The file must be an Excel .xlsx file');
    }
    const sheet = workbook.getWorksheet(DATA_SHEET) ?? workbook.worksheets[0];
    if (!sheet) throw fileError(`The file has no sheet "${DATA_SHEET}"`);

    // headers (row 1): exactly the template's, any order, a trailing "*" tolerated
    const keyAt = new Map<number, string>();
    const seen = new Set<string>();
    sheet.getRow(1).eachCell((cell, colNumber) => {
      const header = asText(cellOf(cell.value))?.replace(/\*$/, '').trim();
      if (!header) return;
      const column = columns.find((c) => c.header === header);
      if (!column) throw fileError(`Unknown column "${header}"`);
      if (seen.has(column.key)) {
        throw fileError(`The column "${header}" appears twice`);
      }
      seen.add(column.key);
      keyAt.set(colNumber, column.key);
    });
    const missing = columns.filter((c) => c.required && !seen.has(c.key));
    if (missing.length) {
      throw fileError(
        `Missing column(s): ${missing.map((c) => `"${c.header}"`).join(', ')}`,
      );
    }

    const rows: SheetRow[] = [];
    sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
      if (rowNumber === 1) return;
      const values: Record<string, Cell> = {};
      let empty = true;
      for (const [colNumber, key] of keyAt) {
        const value = cellOf(excelRow.getCell(colNumber).value);
        values[key] = value;
        if (value !== undefined) empty = false;
      }
      if (!empty) rows.push({ row: rowNumber, values });
    });
    if (rows.length === 0) throw fileError('The file has no data rows');
    if (rows.length > MAX_ROWS) {
      throw fileError(
        `The file has ${rows.length} rows: at most ${MAX_ROWS} rows per import`,
      );
    }
    return rows;
  }

  /** opening-stock: the warehouse of the form (active, in the user's branch scope, not the damaged one). */
  private async checkWarehouse(
    db: Db,
    warehouseId: string | undefined,
    user: AuthUser,
  ) {
    if (!warehouseId) {
      throw new BadRequestException(
        errorBody(
          400,
          'warehouseId is required for opening-stock',
          ErrorCode.VALIDATION_FAILED,
          'warehouseId',
        ),
      );
    }
    const warehouse = await assertExists(
      db.inventory,
      'warehouseId',
      warehouseId,
    );
    await assertWarehouseInScope(db, user, warehouseId, 'warehouseId');
    // openWith() refuses it too, row by row; here the preview (dryRun) says so.
    await assertNotDamaged(db, warehouseId);
    return warehouse;
  }

  private hasErrors(count: number) {
    return fileError(
      `The file has ${count} error(s): check it with dryRun=true first`,
      ErrorCode.VALIDATION_FAILED,
    );
  }

  // --------------------------------------------------------------- the rows

  /**
   * Every check of every row, with READS only (db = prisma for the preview,
   * the import's tx for the real one). Errors sorted by row, then by the
   * column's place in the template.
   */
  private async check(
    db: Db,
    type: ImportType,
    rows: SheetRow[],
    columns: ImportColumn[],
    warehouseId: string | undefined,
  ): Promise<Checked> {
    const ctx = new RowContext(db, columns);
    const prepared: Prepared[] = [];
    for (const r of rows) {
      const item =
        type === 'products'
          ? await this.checkProduct(ctx, r)
          : type === 'customers'
            ? await this.checkCustomer(ctx, r)
            : type === 'suppliers'
              ? await this.checkSupplier(ctx, r)
              : await this.checkOpening(ctx, r, warehouseId!);
      if (item && !ctx.rowHasErrors(r.row)) prepared.push(item);
    }
    const order = new Map(columns.map((c, i) => [c.header, i]));
    const errors = ctx.errors.sort(
      (a, b) =>
        a.row - b.row ||
        (order.get(a.column ?? '') ?? 99) - (order.get(b.column ?? '') ?? 99),
    );
    return { total: rows.length, prepared, errors };
  }

  private async checkProduct(
    ctx: RowContext,
    r: SheetRow,
  ): Promise<Prepared | null> {
    const v = r.values;
    const itemType = ctx.fromList(r.row, 'itemType', v.itemType, ITEM_TYPES);
    const hasExpiryDate = ctx.fromList(
      r.row,
      'hasExpiryDate',
      v.hasExpiryDate,
      YES_NO,
    );
    const categoryId = await ctx.byName(
      r.row,
      'category',
      v.category,
      'category',
    );
    const primaryItemUnitId = await ctx.byName(
      r.row,
      'primaryUnit',
      v.primaryUnit,
      'unit',
    );
    const dto = await ctx.dto(r.row, CreateProductDto, PRODUCT_FIELDS, {
      name: asText(v.name),
      barcode: asText(v.barcode),
      categoryId,
      primaryItemUnitId,
      itemType,
      retailPrice: v.retailPrice,
      wholesalePrice: v.wholesalePrice,
      bulkWholesalePrice: v.bulkWholesalePrice,
      reorderLimit: v.reorderLimit,
      hasExpiryDate,
      etaCodeType: asText(v.etaCodeType),
      etaItemCode: asText(v.etaItemCode),
      taxPercent: v.taxPercent,
    });
    // barcodes are checked from the cell, whatever else is wrong in the row,
    // so a later row repeating it is reported too
    const barcode = asText(v.barcode);
    if (barcode) await ctx.barcode(r.row, 'barcode', barcode);

    let unit: CreateProductUnitDto | undefined;
    if (
      v.extraUnit !== undefined ||
      v.extraFactor !== undefined ||
      v.extraBarcode !== undefined
    ) {
      const itemUnitId = await ctx.byName(
        r.row,
        'extraUnit',
        v.extraUnit,
        'unit',
      );
      unit = await ctx.dto(r.row, CreateProductUnitDto, UNIT_FIELDS, {
        itemUnitId,
        factor: v.extraFactor,
        barcode: asText(v.extraBarcode),
      });
      if (
        unit &&
        dto &&
        ctx.isResolved(itemUnitId) &&
        ctx.isResolved(primaryItemUnitId)
      ) {
        // the screen's rule: not the primary unit
        await ctx.attempt(r.row, UNIT_FIELDS, () =>
          this.productUnits.assertUnitAllowed(
            { primaryItemUnitId: dto.primaryItemUnitId },
            unit!.itemUnitId,
            ctx.db,
          ),
        );
      }
      const unitBarcode = asText(v.extraBarcode);
      if (unitBarcode && unitBarcode === barcode) {
        ctx.add(
          r.row,
          'extraBarcode',
          ErrorCode.ALREADY_EXISTS,
          'barcode is the same as the product barcode of this row',
        );
      } else if (unitBarcode) {
        await ctx.barcode(r.row, 'extraBarcode', unitBarcode);
      }
    }
    return dto ? { kind: 'product', row: r.row, dto, unit } : null;
  }

  private async checkCustomer(
    ctx: RowContext,
    r: SheetRow,
  ): Promise<Prepared | null> {
    const v = r.values;
    const customerType = ctx.fromList(
      r.row,
      'customerType',
      v.customerType,
      CUSTOMER_TYPES,
    );
    const dto = await ctx.dto(
      r.row,
      CreateCustomerDto,
      {},
      {
        name: asText(v.name),
        phone: asText(v.phone),
        address: asText(v.address),
        taxNumber: asText(v.taxNumber),
        commercialRecord: asText(v.commercialRecord),
        creditLimit: v.creditLimit,
        openingBalance: v.openingBalance,
        customerType,
        nationalId: asText(v.nationalId),
      },
    );
    return dto ? { kind: 'customer', row: r.row, dto } : null;
  }

  private async checkSupplier(
    ctx: RowContext,
    r: SheetRow,
  ): Promise<Prepared | null> {
    const v = r.values;
    const dto = await ctx.dto(
      r.row,
      CreateSupplierDto,
      {},
      {
        name: asText(v.name),
        taxNumber: asText(v.taxNumber),
        contactPerson: asText(v.contactPerson),
        phone: asText(v.phone),
        email: asText(v.email),
        openingBalance: v.openingBalance,
      },
    );
    return dto ? { kind: 'supplier', row: r.row, dto } : null;
  }

  private async checkOpening(
    ctx: RowContext,
    r: SheetRow,
    warehouseId: string,
  ): Promise<Prepared | null> {
    const v = r.values;
    const productId = await ctx.productByCodeOrBarcode(
      r.row,
      asText(v.product),
    );
    const dto = await ctx.dto(
      r.row,
      CreateProductInventoryDto,
      OPENING_FIELDS,
      {
        productId,
        quantity: v.quantity,
        costPrice: v.costPrice,
      },
    );
    if (!dto || !ctx.isResolved(productId)) return null;
    const earlier = ctx.firstRowOf(`product:${productId}`, r.row);
    if (earlier) {
      ctx.add(
        r.row,
        'product',
        ErrorCode.BAD_REQUEST,
        `the product is already in row ${earlier}`,
      );
      return null;
    }
    const active = await ctx.db.productInventory.findFirst({
      where: { productId, inventoryId: warehouseId, deletedAt: null },
      select: { id: true },
    });
    if (active) {
      ctx.add(
        r.row,
        'product',
        ErrorCode.BAD_REQUEST,
        'already has stock in this warehouse: use a stock count or an adjustment',
      );
      return null;
    }
    // a SERVICE item has no stock: StockService's own error
    await ctx.attempt(r.row, OPENING_FIELDS, () =>
      this.stock.assertNotService(ctx.db, productId),
    );
    return { kind: 'opening', row: r.row, dto, warehouseId };
  }

  /** The real write of one checked row: the SAME function as the screen (rule 6). */
  private async write(
    tx: Prisma.TransactionClient,
    item: Prepared,
    columns: ImportColumn[],
    user: AuthUser,
  ) {
    const failed = (fields: Record<string, string>) => (e: unknown) => {
      if (!(e instanceof HttpException)) throw e;
      // something changed since the checks (or a rule the preview can't see): the whole file rolls back
      const body = e.getResponse() as Partial<ErrorBody>;
      const key = fields[body.field ?? ''];
      const header = columns.find((c) => c.key === key)?.header ?? null;
      throw fileError(
        `The file has 1 error(s): row ${item.row}${header ? `, ${header}` : ''}: ${String(body.message ?? e.message)}`,
        ErrorCode.VALIDATION_FAILED,
      );
    };
    switch (item.kind) {
      case 'product': {
        const product = await this.products
          .createWith(tx, item.dto)
          .catch(failed(PRODUCT_FIELDS));
        if (item.unit) {
          await this.productUnits
            .createWith(tx, product.id, item.unit)
            .catch(failed(UNIT_FIELDS));
        }
        return;
      }
      case 'customer':
        await this.customers.createWith(tx, item.dto, user).catch(failed({}));
        return;
      case 'supplier':
        await this.suppliers.createWith(tx, item.dto, user).catch(failed({}));
        return;
      case 'opening':
        await this.productInventory
          .openWith(tx, item.warehouseId, item.dto, user)
          .catch(failed(OPENING_FIELDS));
        return;
    }
  }
}

/** A name that matched nothing / several: a placeholder that passes the DTO (the lookup error is reported). */
const UNRESOLVED = '\u0000unresolved';

/**
 * The state of ONE check pass over a file: the errors, the barcodes / products
 * already seen in earlier rows, and a cache of the name lookups.
 */
class RowContext {
  readonly errors: RowError[] = [];
  private readonly firstRow = new Map<string, number>();
  private readonly names = new Map<string, { id?: string; count: number }>();

  constructor(
    readonly db: Db,
    private readonly columns: ImportColumn[],
  ) {}

  private header(key: string) {
    return this.columns.find((c) => c.key === key)?.header ?? null;
  }

  add(row: number, key: string | null, code: ErrorCode, message: string) {
    this.errors.push({
      row,
      column: key ? this.header(key) : null,
      code,
      message,
    });
  }

  rowHasErrors(row: number) {
    return this.errors.some((e) => e.row === row);
  }

  isResolved(id: string | undefined): id is string {
    return id !== undefined && id !== UNRESOLVED;
  }

  /** The row where `key` was first seen (and remember this row if it is the first). */
  firstRowOf(key: string, row: number): number | undefined {
    const first = this.firstRow.get(key);
    if (first === undefined) this.firstRow.set(key, row);
    return first;
  }

  /** An Arabic list value (مخزني / خدمي ...) -> its value; anything else -> BAD_REQUEST. */
  fromList<T>(
    row: number,
    key: string,
    cell: Cell,
    list: Record<string, T>,
  ): T | undefined {
    if (cell === undefined) return undefined;
    const value = list[String(cell)];
    if (value === undefined) {
      const allowed = Object.keys(list)
        .map((k) => `"${k}"`)
        .join(' or ');
      this.add(
        row,
        key,
        ErrorCode.BAD_REQUEST,
        `${this.header(key)} must be ${allowed}`,
      );
    }
    return value;
  }

  /** The screen's DTO + class-validator; every invalid property -> VALIDATION_FAILED on its column. */
  async dto<T extends object>(
    row: number,
    cls: new () => T,
    fields: Record<string, string>,
    plain: Record<string, unknown>,
  ): Promise<T | undefined> {
    const dto = plainToInstance(cls, plain);
    const problems = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    for (const p of problems) {
      this.add(
        row,
        fields[p.property] ?? p.property,
        ErrorCode.VALIDATION_FAILED,
        Object.values(p.constraints ?? {}).join(', '),
      );
    }
    return problems.length ? undefined : dto;
  }

  /** A category / unit by name: trimmed, case-insensitive, active only. */
  async byName(
    row: number,
    key: string,
    cell: Cell,
    what: 'category' | 'unit',
  ): Promise<string | undefined> {
    const name = asText(cell);
    if (name === undefined) return undefined; // the DTO reports a missing required one
    const cacheKey = `${what}:${name.toLowerCase()}`;
    let found = this.names.get(cacheKey);
    if (!found) {
      const where = {
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' as const },
      };
      const matches =
        what === 'category'
          ? await this.db.categories.findMany({
              where,
              select: { id: true },
              take: 2,
            })
          : await this.db.itemUnit.findMany({
              where,
              select: { id: true },
              take: 2,
            });
      found = { id: matches[0]?.id, count: matches.length };
      this.names.set(cacheKey, found);
    }
    if (found.count === 0) {
      this.add(
        row,
        key,
        ErrorCode.DOES_NOT_EXIST,
        `${what} "${name}" does not exist`,
      );
      return UNRESOLVED;
    }
    if (found.count > 1) {
      this.add(
        row,
        key,
        ErrorCode.BAD_REQUEST,
        `more than one ${what} has this name`,
      );
      return UNRESOLVED;
    }
    return found.id;
  }

  /** opening-stock: an active product by its code first, then by its own barcode. */
  async productByCodeOrBarcode(row: number, value: string | undefined) {
    if (value === undefined) return undefined;
    const product =
      (await this.db.product.findFirst({
        where: {
          code: { equals: value, mode: 'insensitive' },
          deletedAt: null,
        },
        select: { id: true },
      })) ??
      (await this.db.product.findFirst({
        where: { barcode: value, deletedAt: null },
        select: { id: true },
      }));
    if (!product) {
      this.add(
        row,
        'product',
        ErrorCode.DOES_NOT_EXIST,
        `product "${value}" does not exist`,
      );
      return UNRESOLVED;
    }
    return product.id;
  }

  /** A barcode: not in an earlier row of the file (product or unit), not in the DB (Task 8). */
  async barcode(row: number, key: string, barcode: string) {
    const earlier = this.firstRowOf(`barcode:${barcode}`, row);
    if (earlier) {
      this.add(
        row,
        key,
        ErrorCode.ALREADY_EXISTS,
        `barcode is already used in row ${earlier}`,
      );
      return;
    }
    await this.attempt(row, { barcode: key }, () =>
      assertBarcodeFree(this.db, barcode, {}),
    );
  }

  /** Run one of the services' checks; its HttpException -> an error of this row. */
  async attempt(
    row: number,
    fields: Record<string, string>,
    check: () => Promise<unknown>,
  ) {
    try {
      await check();
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      const body = e.getResponse() as Partial<ErrorBody>;
      const message = Array.isArray(body.message)
        ? body.message.join(', ')
        : String(body.message ?? e.message);
      this.add(
        row,
        fields[body.field ?? ''] ?? null,
        body.code ?? ErrorCode.BAD_REQUEST,
        message,
      );
    }
  }
}

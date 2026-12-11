import { HttpException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  DocumentStatus,
  JournalSource,
  StockMovementType,
  VoucherType,
} from '../../generated/prisma/enums.js';
import { cairoDate } from '../utils/document/document-lines';
import {
  deliveredDocStatus,
  EntryDocumentType,
  JournalService,
  sourceKeyOf,
} from './journal.service';
import type { PartyType } from './stock-entries';

type Tx = Prisma.TransactionClient;
type Outcome = 'created' | 'skipped';

export interface BackfillSummary {
  created: number;
  skipped: number;
  failed: number;
}

/** One thing that needs (or may need) an entry: a party, a movement, a document. */
interface Source {
  step: 1 | 2 | 3 | 4; // the task's table: 1 parties, 2 movements, 3 documents, 4 cancels
  label: string; // for the log: "SI SI-2026-000001", "STOCK_ADJUSTMENT movement <id>"
  entryDate: Date; // the date the entry gets (sort key 1)
  at: Date; // when it happened: posting / cancel / movement / creation time (sort key 2)
  /** Already done? Checked first in memory, then again inside the tx. */
  done: (known: Known) => boolean;
  run: (tx: Tx) => Promise<Outcome>;
}

/** What already has an entry (loaded once, so a re-run opens no transaction). */
interface Known {
  sourceKeys: Set<string>;
  openingParties: Set<string>; // "CUSTOMER_OPENING:<id>" / "SUPPLIER_OPENING:<id>"
}

/** A posted / cancelled document, as every document table stores it. */
interface DocRow {
  id: string;
  code: string;
  date: Date; // invoiceDate / returnDate / transferDate / countDate / voucherDate / expenseDate / dayDate / scrapDate / deliveredDate (a cash transfer: transferDate)
  status: DocumentStatus;
  createdBy: string;
  createdDate: Date;
  postedBy: string | null;
  postedDate: Date | null;
  cancelledBy?: string | null; // stock counts can't be cancelled
  cancelledDate?: Date | null;
}

type TypedDoc = [EntryDocumentType, DocRow];

const ZERO = new Prisma.Decimal(0);
const HAS_EFFECT = [DocumentStatus.POSTED, DocumentStatus.CANCELLED];
const docWhere = { status: { in: HAS_EFFECT }, deletedAt: null };
const docSelect = {
  id: true,
  code: true,
  status: true,
  createdBy: true,
  createdDate: true,
  postedBy: true,
  postedDate: true,
};
const cancelSelect = { cancelledBy: true, cancelledDate: true };

/**
 * Retroactive journal entries (Week 4 Task 6, القيود بأثر رجعي).
 *
 * Documents / stock movements / opening balances made BEFORE the accounting
 * (Tasks 4-5) have no entry. run() goes over them and writes ONLY the missing
 * entries, with the very same JournalService functions as posting does
 * (recordDocument, reverseDocument, recordStockAdjustment,
 * recordPartyOpening), so an old document gets exactly the entry it would
 * have got if it had been posted today. The 4 steps of the task:
 *   1. every active customer / supplier with openingBalance != 0 and no
 *      *_OPENING entry yet -> its opening entry (dated its creation day)
 *   2. every OPENING / ADJUSTMENT stock movement without a sourceType (= from
 *      product-inventory) -> OPENING_STOCK / STOCK_ADJUSTMENT entry, dated the
 *      movement's day in Cairo. old value = balanceAfter x avgCostAfter of the
 *      previous movement of the same product + warehouse (none -> 0), new
 *      value = the same for the movement itself
 *   3. every active POSTED / CANCELLED PI PR SI SR ST SC RV PV VX VD CT SW MO ->
 *      recordDocument (dated the document date; RV / PV = the vouchers of
 *      Task 7, VX / VD = the vehicle expenses / days of Week 7, CT = the cash
 *      transfers, SW = the scrap notes and MO = the DELIVERED maintenance
 *      orders of Week 8, which always get
 *      their entry at posting: the backfill only writes one if it went
 *      missing, and leaves the document's journalEntryId alone)
 *   4. every CANCELLED one of them -> reverseDocument, after the original
 * All the sources are run in ONE timeline, ordered by entry date, then by the
 * time it happened (posting / cancel / movement / creation), then by step, so
 * the JE numbers follow the dates and a reversal always comes after its
 * original. ONE transaction per source: a failure is logged (type + code)
 * and the run goes on.
 * createdBy of an entry = the document's postedBy (a reversal: cancelledBy),
 * the movement's createdBy, or the oldest system administrator (opening balances).
 * Idempotent: keyed sources (documents, movements) are found by sourceKey,
 * a party with ANY *_OPENING entry is skipped -> a second run creates nothing.
 * It never writes a document or the stock: only JournalService writes, and
 * only journal tables.
 */
@Injectable()
export class JournalBackfillService {
  private readonly logger = new Logger(JournalBackfillService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
  ) {}

  async run(): Promise<BackfillSummary> {
    const summary: BackfillSummary = { created: 0, skipped: 0, failed: 0 };
    const known = await this.known();
    const sources = [
      ...(await this.partySources()),
      ...(await this.movementSources()),
      ...(await this.documentSources()),
    ].sort(
      (a, b) =>
        a.entryDate.getTime() - b.entryDate.getTime() ||
        a.at.getTime() - b.at.getTime() ||
        a.step - b.step,
    );

    for (const source of sources) {
      if (source.done(known)) {
        summary.skipped++;
        continue;
      }
      try {
        const outcome = await this.prisma.$transaction((tx) => source.run(tx));
        summary[outcome]++;
        if (outcome === 'created') this.logger.log(`entry for ${source.label}`);
      } catch (error) {
        summary.failed++;
        this.logger.error(`${source.label} failed: ${errorText(error)}`);
      }
    }
    this.logger.log(
      `done: ${summary.created} created, ${summary.skipped} skipped, ${summary.failed} failed`,
    );
    return summary;
  }

  /** The keys of the entries that already exist (reads are free). */
  private async known(): Promise<Known> {
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        OR: [
          { sourceKey: { not: null } },
          {
            sourceType: {
              in: [
                JournalSource.CUSTOMER_OPENING,
                JournalSource.SUPPLIER_OPENING,
              ],
            },
          },
        ],
      },
      select: { sourceKey: true, sourceType: true, sourceId: true },
    });
    const known: Known = { sourceKeys: new Set(), openingParties: new Set() };
    for (const e of entries) {
      if (e.sourceKey) known.sourceKeys.add(e.sourceKey);
      else if (e.sourceId) {
        known.openingParties.add(`${e.sourceType}:${e.sourceId}`);
      }
    }
    return known;
  }

  /** true when an entry with this sourceKey exists (inside the tx). */
  private async hasKey(tx: Tx, sourceKey: string) {
    const entry = await tx.journalEntry.findUnique({
      where: { sourceKey },
      select: { id: true },
    });
    return entry !== null;
  }

  // ------------------------------------------------------------ step 1

  /** Active customers / suppliers with an opening balance. */
  private async partySources(): Promise<Source[]> {
    const where = { deletedAt: null, openingBalance: { not: ZERO } };
    const select = { id: true, code: true, createdAt: true };
    const [customers, suppliers] = await Promise.all([
      this.prisma.customer.findMany({ where, select }),
      this.prisma.supplier.findMany({ where, select }),
    ]);
    const source = (
      type: PartyType,
      party: { id: string; code: string; createdAt: Date },
    ): Source => {
      const sourceType =
        type === 'CUSTOMER'
          ? JournalSource.CUSTOMER_OPENING
          : JournalSource.SUPPLIER_OPENING;
      return {
        step: 1,
        label: `${sourceType} ${party.code}`,
        entryDate: cairoDate(party.createdAt),
        at: party.createdAt,
        done: (known) => known.openingParties.has(`${sourceType}:${party.id}`),
        run: async (tx) => {
          const existing = await tx.journalEntry.findFirst({
            where: { sourceType, sourceId: party.id },
            select: { id: true },
          });
          if (existing) return 'skipped';
          // the stored party, read again inside the tx
          const row =
            type === 'CUSTOMER'
              ? await tx.customer.findUniqueOrThrow({
                  where: { id: party.id },
                })
              : await tx.supplier.findUniqueOrThrow({
                  where: { id: party.id },
                });
          const entry = await this.journal.recordPartyOpening(
            tx,
            type,
            row,
            await this.oldestSuperAdmin(tx),
          );
          return entry ? 'created' : 'skipped';
        },
      };
    };
    return [
      ...customers.map((c) => source('CUSTOMER', c)),
      ...suppliers.map((s) => source('SUPPLIER', s)),
    ];
  }

  /**
   * createdBy of an opening-balance entry: the oldest active system
   * administrator (a user whose role has isSuperAdmin = role-superadmin, the
   * old SUPERADMIN; like the stock_movements migration), else the oldest user.
   */
  private async oldestSuperAdmin(tx: Tx): Promise<string> {
    const user =
      (await tx.user.findFirst({
        where: { role: { isSuperAdmin: true }, deletedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      })) ??
      (await tx.user.findFirst({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      }));
    if (!user) throw new Error('No user to use as createdBy');
    return user.id;
  }

  // ------------------------------------------------------------ step 2

  /** OPENING / ADJUSTMENT movements of product-inventory (no sourceType). */
  private async movementSources(): Promise<Source[]> {
    const movements = await this.prisma.stockMovement.findMany({
      where: {
        sourceType: null,
        type: {
          in: [StockMovementType.OPENING, StockMovementType.ADJUSTMENT],
        },
      },
      orderBy: [{ movementDate: 'asc' }, { createdDate: 'asc' }, { id: 'asc' }],
    });
    return movements.map((movement): Source => {
      const type =
        movement.type === StockMovementType.OPENING ? 'OPENING' : 'ADJUSTMENT';
      const sourceType =
        type === 'OPENING'
          ? JournalSource.OPENING_STOCK
          : JournalSource.STOCK_ADJUSTMENT;
      const key = sourceKeyOf(sourceType, movement.id)!;
      return {
        step: 2,
        label: `${sourceType} movement ${movement.id}`,
        entryDate: cairoDate(movement.movementDate),
        at: movement.movementDate,
        done: (known) => known.sourceKeys.has(key),
        run: async (tx) => {
          if (await this.hasKey(tx, key)) return 'skipped';
          // The previous movement on the item card (same product + warehouse,
          // order movementDate, createdDate, id) = the balance before it.
          const before = await tx.stockMovement.findFirst({
            where: {
              productId: movement.productId,
              warehouseId: movement.warehouseId,
              OR: [
                { movementDate: { lt: movement.movementDate } },
                {
                  movementDate: movement.movementDate,
                  createdDate: { lt: movement.createdDate },
                },
                {
                  movementDate: movement.movementDate,
                  createdDate: movement.createdDate,
                  id: { lt: movement.id },
                },
              ],
            },
            orderBy: [
              { movementDate: 'desc' },
              { createdDate: 'desc' },
              { id: 'desc' },
            ],
            select: { balanceAfter: true, avgCostAfter: true },
          });
          const entry = await this.journal.recordStockAdjustment(
            tx,
            {
              movement,
              previous: before
                ? {
                    quantity: before.balanceAfter,
                    costPrice: before.avgCostAfter,
                  }
                : { quantity: ZERO, costPrice: ZERO },
              balance: {
                quantity: movement.balanceAfter,
                costPrice: movement.avgCostAfter,
              },
            },
            type,
            movement.createdBy,
            cairoDate(movement.movementDate),
          );
          return entry ? 'created' : 'skipped';
        },
      };
    });
  }

  // ------------------------------------------------------------ steps 3 + 4

  /** Every active POSTED / CANCELLED document, + a reversal for CANCELLED ones. */
  private async documentSources(): Promise<Source[]> {
    const select = { ...docSelect, ...cancelSelect };
    const [pi, pr, si, sr, st, sc, vouchers, vx, vd, ct, sw, mo] =
      await Promise.all([
        this.prisma.purchaseInvoice.findMany({
          where: docWhere,
          select: { ...select, invoiceDate: true },
        }),
        this.prisma.purchaseReturn.findMany({
          where: docWhere,
          select: { ...select, returnDate: true },
        }),
        this.prisma.salesInvoice.findMany({
          where: docWhere,
          select: { ...select, invoiceDate: true },
        }),
        this.prisma.salesReturn.findMany({
          where: docWhere,
          select: { ...select, returnDate: true },
        }),
        this.prisma.stockTransfer.findMany({
          where: docWhere,
          select: { ...select, transferDate: true },
        }),
        this.prisma.stockCount.findMany({
          where: docWhere,
          select: { ...docSelect, countDate: true },
        }),
        this.prisma.voucher.findMany({
          where: docWhere,
          select: { ...select, voucherDate: true, voucherType: true },
        }),
        this.prisma.vehicleExpense.findMany({
          where: docWhere,
          select: { ...select, expenseDate: true },
        }),
        this.prisma.vehicleDay.findMany({
          where: docWhere,
          select: { ...select, dayDate: true },
        }),
        this.prisma.cashTransfer.findMany({
          where: docWhere,
          select: { ...select, transferDate: true },
        }),
        this.prisma.scrapNote.findMany({
          where: docWhere,
          select: { ...select, scrapDate: true },
        }),
        // MO: the ones that were delivered (no other one has an entry)
        this.prisma.maintenanceOrder.findMany({
          where: { deletedAt: null, deliveredBy: { not: null } },
          select: {
            id: true,
            code: true,
            status: true,
            createdBy: true,
            createdDate: true,
            deliveredBy: true,
            deliveredDate: true,
            ...cancelSelect,
          },
        }),
      ]);
    const docs: TypedDoc[] = [
      ...pi.map((d): TypedDoc => ['PI', { ...d, date: d.invoiceDate }]),
      ...pr.map((d): TypedDoc => ['PR', { ...d, date: d.returnDate }]),
      ...si.map((d): TypedDoc => ['SI', { ...d, date: d.invoiceDate }]),
      ...sr.map((d): TypedDoc => ['SR', { ...d, date: d.returnDate }]),
      ...st.map((d): TypedDoc => ['ST', { ...d, date: d.transferDate }]),
      ...sc.map((d): TypedDoc => ['SC', { ...d, date: d.countDate }]),
      ...vouchers.map((d): TypedDoc => [
        d.voucherType === VoucherType.RECEIPT ? 'RV' : 'PV',
        { ...d, date: d.voucherDate },
      ]),
      ...vx.map((d): TypedDoc => ['VX', { ...d, date: d.expenseDate }]),
      ...vd.map((d): TypedDoc => ['VD', { ...d, date: d.dayDate }]),
      ...ct.map((d): TypedDoc => ['CT', { ...d, date: d.transferDate }]),
      ...sw.map((d): TypedDoc => ['SW', { ...d, date: d.scrapDate }]),
      ...mo.map((d): TypedDoc => [
        'MO',
        {
          ...d,
          status: deliveredDocStatus(d.status),
          date: d.deliveredDate!, // set with deliveredBy
          postedBy: d.deliveredBy,
          postedDate: null, // only the day of the delivery is kept
        },
      ]),
    ];
    return docs.flatMap(([type, doc]) => this.docSources(type, doc));
  }

  private docSources(type: EntryDocumentType, doc: DocRow): Source[] {
    const key = sourceKeyOf(type, doc.id)!;
    const postedAt = doc.postedDate ?? doc.createdDate;
    const label = `${type} ${doc.code}`;
    const sources: Source[] = [
      {
        step: 3,
        label,
        entryDate: doc.date,
        at: postedAt,
        done: (known) => known.sourceKeys.has(key),
        run: async (tx) => {
          if (await this.hasKey(tx, key)) return 'skipped';
          const entry = await this.journal.recordDocument(
            tx,
            type,
            doc.id,
            doc.postedBy ?? doc.createdBy,
          );
          return entry ? 'created' : 'skipped'; // null = every amount is 0
        },
      },
    ];
    if (doc.status === DocumentStatus.CANCELLED) {
      const reversalKey = `${key}:REVERSAL`;
      sources.push({
        step: 4,
        label: `${label} (cancel)`,
        entryDate: doc.date, // decision 11: the same date as the original
        at: doc.cancelledDate ?? postedAt,
        done: (known) => known.sourceKeys.has(reversalKey),
        run: async (tx) => {
          if (await this.hasKey(tx, reversalKey)) return 'skipped';
          // null = no original entry (all amounts 0, or step 3 failed and was logged)
          const reversal = await this.journal.reverseDocument(
            tx,
            type,
            doc.id,
            doc.cancelledBy ?? doc.postedBy ?? doc.createdBy,
          );
          return reversal ? 'created' : 'skipped';
        },
      });
    }
    return sources;
  }
}

/** The message of a failure, for the log (an HttpException keeps its body). */
function errorText(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'object' && body !== null && 'message' in body) {
      const { message, code, field } = body as {
        message: unknown;
        code?: unknown;
        field?: unknown;
      };
      const text = Array.isArray(message)
        ? message.join(', ')
        : String(message);
      return [text, code, field].filter(Boolean).join(' | ');
    }
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

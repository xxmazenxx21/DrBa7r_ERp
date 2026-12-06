import { Prisma } from '../../generated/prisma/client.js';
import { auditChanges, auditChangesWithLines } from './audit-changes';
import { cairoDayStart } from './audit.service';

// Unit tests for the audit "before / after" diff (no DB, Week 5 Task 6).
describe('auditChanges', () => {
  it('returns only the changed scalar fields', () => {
    expect(
      auditChanges(
        { name: 'فرشة', retailPrice: 15, notes: null, isActive: true },
        { name: 'فرشة', retailPrice: 16, notes: 'x', isActive: true },
      ),
    ).toEqual({
      retailPrice: { from: 15, to: 16 },
      notes: { from: null, to: 'x' },
    });
  });

  it('compares Decimal and Date as strings', () => {
    const before = {
      netTotal: new Prisma.Decimal('389.88'),
      quantity: new Prisma.Decimal('2'),
      invoiceDate: new Date('2026-12-01T00:00:00.000Z'),
    };
    const after = {
      netTotal: new Prisma.Decimal('194.94'),
      quantity: new Prisma.Decimal('2.0000'), // the same number
      invoiceDate: new Date('2026-12-02T00:00:00.000Z'),
    };
    expect(auditChanges(before, after)).toEqual({
      netTotal: { from: '389.88', to: '194.94' },
      invoiceDate: {
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-02T00:00:00.000Z',
      },
    });
  });

  it('ignores id, createdAt, updatedAt, modifiedDate, deletedAt, relations and arrays', () => {
    expect(
      auditChanges(
        {
          id: 'a',
          createdAt: new Date(1),
          updatedAt: new Date(1),
          modifiedDate: new Date(1),
          deletedAt: null,
          customer: { id: 'c1', name: 'A' },
          lines: [{ id: 'l1' }],
          permissions: ['a'],
        },
        {
          id: 'b',
          createdAt: new Date(2),
          updatedAt: new Date(2),
          modifiedDate: new Date(2),
          deletedAt: new Date(2),
          customer: { id: 'c2', name: 'B' },
          lines: [{ id: 'l2' }, { id: 'l3' }],
          permissions: ['b'],
        },
      ),
    ).toBeNull();
  });

  it('masks the password and never stores the logo', () => {
    expect(
      auditChanges(
        { password: '$2b$10$old', logo: null },
        { password: '$2b$10$new', logo: 'data:image/png;base64,iVBORw0KGgo=' },
      ),
    ).toEqual({
      password: { from: '***', to: '***' },
      logo: { changed: true },
    });
  });

  it('no change at all -> null; a key missing on one side is not compared', () => {
    expect(auditChanges({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBeNull();
    expect(auditChanges({ a: 1 }, { a: 1, extra: 5 })).toBeNull();
    expect(auditChanges(null, { a: 1 })).toBeNull();
  });

  it('auditChangesWithLines adds the line counts', () => {
    expect(auditChangesWithLines({ a: 1 }, { a: 1 }, 1, 1)).toEqual({
      lines: { from: 1, to: 1 },
    });
  });
});

describe('cairoDayStart', () => {
  it('winter: Cairo is UTC+2', () => {
    expect(cairoDayStart('2026-12-01').toISOString()).toBe(
      '2026-11-30T22:00:00.000Z',
    );
  });
  it('summer time: Cairo is UTC+3', () => {
    expect(cairoDayStart('2026-07-15').toISOString()).toBe(
      '2026-07-14T21:00:00.000Z',
    );
  });
});

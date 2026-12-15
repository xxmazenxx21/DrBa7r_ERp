import { P } from '../utils/permissions/permissions';
import { hideSalary } from './salary-fields';

// GET /audit-logs without payroll.view (Week 11 decision 1)
describe('hideSalary', () => {
  const line = {
    entityType: 'Employee',
    changes: {
      basicSalary: { from: '0', to: '3000' },
      allowance: { from: '0', to: '300' },
      insuranceDeduction: { from: '0', to: '250' },
      jobTitle: { from: null, to: 'محاسب' },
    },
  };
  const auditor = { isSuperAdmin: false, permissions: [P.AUDIT_VIEW] };
  const hidden = { from: '***', to: '***' };

  it('no payroll.view: the 3 salary values are ***, the rest of the line stays', () => {
    expect(hideSalary(line, auditor)).toEqual({
      entityType: 'Employee',
      changes: {
        basicSalary: hidden,
        allowance: hidden,
        insuranceDeduction: hidden,
        jobTitle: { from: null, to: 'محاسب' },
      },
    });
    expect(line.changes.basicSalary.to).toBe('3000'); // the input is not changed
  });

  it('payroll.view or the system administrator: as stored', () => {
    const hr = { isSuperAdmin: false, permissions: [P.PAYROLL_VIEW] };
    expect(hideSalary(line, hr)).toBe(line);
    expect(hideSalary(line, { isSuperAdmin: true, permissions: [] })).toBe(
      line,
    );
  });

  it('no payroll.view: the money of an advance and of a payroll is *** too', () => {
    const advance = {
      entityType: 'EmployeeAdvance',
      changes: {
        amount: { from: '1500', to: '2000' },
        installmentAmount: { from: '400', to: '500' },
        notes: { from: null, to: 'x' },
      },
    };
    expect(hideSalary(advance, auditor).changes).toEqual({
      amount: hidden,
      installmentAmount: hidden,
      notes: { from: null, to: 'x' },
    });
    const payroll = {
      entityType: 'Payroll',
      changes: {
        earnedTotal: { from: '4541.87', to: '4431.87' },
        insuranceTotal: { from: '0', to: '250' },
        advanceTotal: { from: '0', to: '500' },
        netTotal: { from: '3791.87', to: '3681.87' },
        netSalary: { from: '2591.87', to: '2481.87' }, // a line's amount
        employeesCount: { from: 1, to: 2 },
        lines: { from: 1, to: 2 },
      },
    };
    expect(hideSalary(payroll, auditor).changes).toEqual({
      earnedTotal: hidden,
      insuranceTotal: hidden,
      advanceTotal: hidden,
      netTotal: hidden,
      netSalary: hidden,
      employeesCount: { from: 1, to: 2 },
      lines: { from: 1, to: 2 },
    });
    const hr = { isSuperAdmin: false, permissions: [P.PAYROLL_VIEW] };
    expect(hideSalary(advance, hr)).toBe(advance);
    expect(hideSalary(payroll, hr)).toBe(payroll);
  });

  it('another entity, or no changes: as stored', () => {
    const other = { ...line, entityType: 'Customer' };
    expect(hideSalary(other, auditor)).toBe(other);
    const empty = { entityType: 'Employee', changes: null };
    expect(hideSalary(empty, auditor)).toBe(empty);
  });
});

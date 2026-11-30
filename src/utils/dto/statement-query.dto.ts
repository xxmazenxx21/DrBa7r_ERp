import { IsDateString, IsOptional } from 'class-validator';

/**
 * ?dateFrom&dateTo of a statement (كشف حساب: GET /customer/:id/statement,
 * /supplier/:id/statement, /accounts/:id/ledger). Both optional and
 * inclusive (the entry date). openingBalance = the balance before dateFrom.
 */
export class StatementQueryDto {
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;
}

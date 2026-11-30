import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { StatementQueryDto } from '../../utils/dto/statement-query.dto';

/** GET /accounts/:id/ledger: ?dateFrom&dateTo (+ the line's branch). */
export class LedgerQueryDto extends StatementQueryDto {
  // only the lines of this branch (missing / deleted -> 404)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}

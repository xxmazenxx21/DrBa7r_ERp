import { IsBoolean, IsDateString, IsOptional } from 'class-validator';
import { ToBoolean } from '../../utils/validation/boolean';

/** GET /accounts/trial-balance query. */
export class TrialBalanceQueryDto {
  // the entries up to this date (inclusive); none = all
  @IsOptional()
  @IsDateString()
  dateTo?: string;

  // true -> also the active leaf accounts that have no line
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  includeZero?: boolean;
}

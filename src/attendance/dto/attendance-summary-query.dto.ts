import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsMonth } from '../../utils/document/month';

/** GET /attendance/summary: the month (required) and the branch. */
export class AttendanceSummaryQueryDto {
  // "2026-11"
  @IsMonth()
  month: string;

  // the employees' branch (not sent = the user's branch, or all of them)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  branchId?: string;
}

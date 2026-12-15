import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';
import { AttendanceStatus } from '../../../generated/prisma/enums.js';

/** One employee on that day. */
export class AttendanceRecordDto {
  // الموظف (active, in the user's scope), once per request
  @IsString()
  @IsNotEmpty()
  employeeId: string;

  // PRESENT حاضر | ABSENT غياب | PAID_LEAVE إجازة مدفوعة | UNPAID_LEAVE إجازة من غير مرتب
  @IsEnum(AttendanceStatus)
  status: AttendanceStatus;

  // دقايق التأخير (0 - 600, default 0), above 0 on PRESENT only
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(600)
  lateMinutes?: number;

  // دقايق الإضافي (0 - 600, default 0), above 0 on PRESENT only
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(600)
  overtimeMinutes?: number;

  // ملاحظات
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(250)
  notes?: string | null;
}

/**
 * POST /attendance (الحضور, Week 11 decision 3): ONE day, 1 to 200 employees.
 * A record REPLACES the old one of the same employee and day (a field that is
 * not sent goes back to its default, not to the old value).
 */
export class SaveAttendanceDto {
  // اليوم "2026-11-03": not after today, not before the employee's hire date
  @IsDateString()
  date: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AttendanceRecordDto)
  records: AttendanceRecordDto[];
}

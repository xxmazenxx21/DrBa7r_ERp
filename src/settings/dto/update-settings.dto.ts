import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsOptionalNotNull, Trim } from '../../utils/validation/optional';
import { MaxDecimalPlaces } from '../../utils/validation/max-decimal-places';

/**
 * PATCH /settings (Week 5 Task 7). Every field optional; send only what
 * changes. null clears an optional text; companyName, defaultTaxPercent
 * and the 3 payroll numbers can't be null (their columns are NOT NULL).
 */
export class UpdateSettingsDto {
  @IsOptionalNotNull()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  companyName?: string; // اسم الشركة

  @IsOptional()
  @IsString()
  @MaxLength(150)
  companyNameEn?: string | null; // الاسم بالإنجليزي

  @IsOptional()
  @IsString()
  @MaxLength(250)
  address?: string | null; // العنوان

  @IsOptional()
  @IsString()
  @MaxLength(500)
  invoiceFooter?: string | null; // تذييل الفاتورة

  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxNumber?: string | null; // الرقم الضريبي

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null; // التليفون

  @IsOptional()
  @IsString()
  @MaxLength(50)
  commercialRecord?: string | null; // السجل التجاري

  @IsOptional()
  @IsString()
  @MaxLength(20)
  etaActivityCode?: string | null; // كود النشاط (المصلحة)

  @IsOptional()
  @IsEmail()
  @MaxLength(150)
  email?: string | null; // الإيميل

  // A suggestion for the frontend only: no document reads it.
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @MaxDecimalPlaces(2)
  @Min(0)
  @Max(100)
  defaultTaxPercent?: number; // الضريبة الافتراضية

  // Week 11 (decision 2): the numbers of the payroll.
  // أجر اليوم = (الأساسي + البدل) / الرقم ده (1 - 31, default 30)
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(31)
  payrollDayDivisor?: number;

  // ساعات العمل في اليوم (1 - 24, max 2 decimals, default 8)
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @MaxDecimalPlaces(2)
  @Min(1)
  @Max(24)
  workHoursPerDay?: number;

  // ساعة الإضافي بكام ساعة (1 - 5, max 2 decimals, default 1.5)
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsNumber()
  @MaxDecimalPlaces(2)
  @Min(1)
  @Max(5)
  overtimeMultiplier?: number;

  // "data:image/png;base64,..." or "data:image/jpeg;base64,...", up to 500KB
  // after decoding (checked by SettingsService: 400 BAD_REQUEST field logo).
  @IsOptional()
  @IsString()
  logo?: string | null; // الشعار
}

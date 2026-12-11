import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../utils/validation/optional';

/**
 * POST /maintenance-orders (استلام جهاز للصيانة, Week 8 Task 3). The server
 * gives the code (MO-2026-000001), the status (RECEIVED) and the warranty
 * (underWarranty / warrantyUntil): any of them in the body -> 400.
 */
export class CreateMaintenanceOrderDto {
  // الفرع اللي استلم
  @IsString()
  @IsNotEmpty()
  branchId: string;

  // العميل
  @IsString()
  @IsNotEmpty()
  customerId: string;

  // الجهاز / الصنف
  @IsString()
  @IsNotEmpty()
  productId: string;

  // الرقم التسلسلي (للمعلومة). null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  serialNumber?: string | null;

  // فاتورة البيع: for the warranty. POSTED, of this customer, with this
  // product. null = none (out of warranty).
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  salesInvoiceId?: string | null;

  // تاريخ الاستلام "2026-12-07" (not in the future)
  @IsDateString()
  receivedDate: string;

  // ميعاد التسليم المتوقع. null clears.
  @IsOptional()
  @IsDateString()
  expectedDate?: string | null;

  // العطل (كلام العميل)
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  complaint: string;

  // الفني: an active employee. null clears.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  technicianId?: string | null;

  // ملاحظات. null clears.
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

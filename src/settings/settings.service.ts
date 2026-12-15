import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { UpdateSettingsDto } from './dto/update-settings.dto';

/** The one row of CompanySetting (inserted by the week5_setup migration). */
export const SETTINGS_ID = 'company';

/** 500KB, measured on the decoded picture (not on the base64 text). */
export const LOGO_MAX_BYTES = 500 * 1024;

const LOGO_PATTERN = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * PURE: is `logo` a PNG / JPEG data URL whose picture is at most 500KB?
 * (base64: every 4 characters = 3 bytes, minus the "=" padding.)
 */
export function isValidLogo(logo: string): boolean {
  const match = LOGO_PATTERN.exec(logo);
  if (!match) return false;
  const base64 = match[2];
  if (base64.length % 4 !== 0) return false;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length / 4) * 3 - padding <= LOGO_MAX_BYTES;
}

/**
 * Company settings (إعدادات الشركة, Week 5 Task 7): ONE row, read by every
 * logged-in user (the print header), changed with settings.manage. No create,
 * no delete. defaultTaxPercent is only stored: the frontend puts it in the
 * tax box of a new invoice; no document reads it on the server. Week 11: the
 * 3 payroll numbers (payrollDayDivisor, workHoursPerDay, overtimeMultiplier)
 * ARE read by the server, when a payroll is computed (Prompt 2).
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async find() {
    const settings = await this.prisma.companySetting.findUnique({
      where: { id: SETTINGS_ID },
    });
    if (!settings) throw new NotFoundException('Company settings not found');
    return ok('Company settings returned successfully', settings);
  }

  /** PATCH /settings: the fields sent; updatedBy = the user; ONE audit UPDATE line. */
  async update(dto: UpdateSettingsDto, user: AuthUser) {
    if (typeof dto.logo === 'string' && !isValidLogo(dto.logo)) {
      throw new BadRequestException(
        errorBody(
          400,
          'logo must be a PNG or JPEG data URL up to 500KB',
          ErrorCode.BAD_REQUEST,
          'logo',
        ),
      );
    }
    const settings = await this.prisma.$transaction(async (tx) => {
      const before = await tx.companySetting.findUnique({
        where: { id: SETTINGS_ID },
      });
      if (!before) throw new NotFoundException('Company settings not found');
      const after = await tx.companySetting.update({
        where: { id: SETTINGS_ID },
        data: {
          companyName: dto.companyName,
          companyNameEn: dto.companyNameEn,
          address: dto.address,
          invoiceFooter: dto.invoiceFooter,
          taxNumber: dto.taxNumber,
          phone: dto.phone,
          commercialRecord: dto.commercialRecord,
          etaActivityCode: dto.etaActivityCode,
          email: dto.email,
          defaultTaxPercent: dto.defaultTaxPercent,
          // Week 11 (decision 2)
          payrollDayDivisor: dto.payrollDayDivisor,
          workHoursPerDay: dto.workHoursPerDay,
          overtimeMultiplier: dto.overtimeMultiplier,
          logo: dto.logo,
          updatedBy: user.sub,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'CompanySetting',
        entityId: SETTINGS_ID,
        entityCode: SETTINGS_ID,
        changes: auditChanges(before, after), // the logo as { changed: true }
      });
      return after;
    });
    return ok('Company settings updated successfully', settings);
  }
}

import { IsBoolean, IsOptional } from 'class-validator';
import { ToBoolean } from '../../utils/validation/boolean';

export class ImportQueryDto {
  // ?dryRun=true: check the whole file, save nothing (the preview).
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  dryRun?: boolean;
}

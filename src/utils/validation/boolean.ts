import { Transform } from 'class-transformer';

/**
 * For boolean QUERY parameters (?flat=true): a query string is always text, and
 * @Type(() => Boolean) would turn "false" into true. This turns exactly "true" /
 * "false" into true / false and leaves anything else as it is, so @IsBoolean()
 * rejects it (400 VALIDATION_FAILED). Combine with @IsOptional() @IsBoolean().
 */
export const ToBoolean = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  );

import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

/** The text fields of the multipart form (the file itself is "file"). */
export class ImportBodyDto {
  // opening-stock only: the warehouse that receives the stock (ignored by the other types)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  warehouseId?: string;
}

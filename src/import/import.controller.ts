import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ImportService } from './import.service';
import { ImportQueryDto } from './dto/import-query.dto';
import { ImportBodyDto } from './dto/import-body.dto';
import { MAX_FILE_BYTES, XLSX_MIME } from './import-columns';
import { Permissions } from '../decorators/permissions.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';
import { P } from '../utils/permissions/permissions';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';

/** multer's limits.fileSize -> 413 "File too large": the import answers 400 field file instead. */
@Catch(PayloadTooLargeException)
class FileTooLargeFilter implements ExceptionFilter {
  catch(_exception: PayloadTooLargeException, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(400)
      .json(
        errorBody(
          400,
          'The file must be at most 5MB',
          ErrorCode.BAD_REQUEST,
          'file',
        ),
      );
  }
}

/** Import from Excel (Week 5 Task 9): products, customers, suppliers, opening-stock. */
@Controller('import')
export class ImportController {
  constructor(private readonly importService: ImportService) {}

  // The empty template of a type (.xlsx). Unknown type -> 404.
  @Get('templates/:type')
  @Permissions(P.IMPORT_RUN)
  async template(@Param('type') type: string) {
    const file = await this.importService.template(type);
    return new StreamableFile(file, {
      type: XLSX_MIME,
      disposition: `attachment; filename="${type}.xlsx"`,
    });
  }

  // multipart: "file" (+ "warehouseId" for opening-stock). ?dryRun=true = the preview (200).
  @Post(':type')
  @Permissions(P.IMPORT_RUN)
  @UseFilters(FileTooLargeFilter)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES, files: 1 } }), // memory storage
  )
  run(
    @Param('type') type: string,
    @Query() query: ImportQueryDto,
    @Body() body: ImportBodyDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.dryRun) res.status(200); // nothing is created
    return this.importService.run(
      type,
      file,
      body.warehouseId,
      query.dryRun === true,
      user,
    );
  }
}

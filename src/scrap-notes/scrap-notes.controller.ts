import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ScrapNotesService } from './scrap-notes.service';
import { CreateScrapNoteDto } from './dto/create-scrap-note.dto';
import { UpdateScrapNoteDto } from './dto/update-scrap-note.dto';
import { ScrapNoteQueryDto } from './dto/scrap-note-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

/** /scrap-notes (إذن هالك, numbers SW-2026-000001), Week 8 Task 2. */
@Controller('scrap-notes')
export class ScrapNotesController {
  constructor(private readonly notes: ScrapNotesService) {}

  @Post()
  @Permissions(P.SCRAP_NOTES_CREATE)
  create(@Body() dto: CreateScrapNoteDto, @CurrentUser() user: AuthUser) {
    return this.notes.create(dto, user);
  }

  @Get()
  @Permissions(P.SCRAP_NOTES_VIEW)
  findAll(@Query() query: ScrapNoteQueryDto, @CurrentUser() user: AuthUser) {
    return this.notes.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.SCRAP_NOTES_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notes.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.SCRAP_NOTES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateScrapNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.SCRAP_NOTES_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notes.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.SCRAP_NOTES_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notes.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.SCRAP_NOTES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notes.cancel(id, user);
  }
}

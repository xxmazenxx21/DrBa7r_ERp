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
import { JournalEntriesService } from './journal-entries.service';
import { CreateJournalEntryDto } from './dto/create-journal-entry.dto';
import { UpdateJournalEntryDto } from './dto/update-journal-entry.dto';
import { JournalEntryQueryDto } from './dto/journal-entry-query.dto';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('journal-entries')
export class JournalEntriesController {
  constructor(private readonly journalEntriesService: JournalEntriesService) {}

  @Post()
  @Permissions(P.JOURNAL_ENTRIES_CREATE)
  create(@Body() dto: CreateJournalEntryDto, @CurrentUser() user: AuthUser) {
    return this.journalEntriesService.create(dto, user);
  }

  @Get()
  @Permissions(P.JOURNAL_ENTRIES_VIEW)
  findAll(@Query() query: JournalEntryQueryDto, @CurrentUser() user: AuthUser) {
    return this.journalEntriesService.findAll(query, user);
  }

  @Get(':id')
  @Permissions(P.JOURNAL_ENTRIES_VIEW)
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.journalEntriesService.findOne(id, user);
  }

  @Patch(':id')
  @Permissions(P.JOURNAL_ENTRIES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateJournalEntryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.journalEntriesService.update(id, dto, user);
  }

  @Delete(':id')
  @Permissions(P.JOURNAL_ENTRIES_CREATE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.journalEntriesService.remove(id, user);
  }

  @Post(':id/post')
  @Permissions(P.JOURNAL_ENTRIES_POST)
  post(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.journalEntriesService.post(id, user);
  }

  @Post(':id/cancel')
  @Permissions(P.JOURNAL_ENTRIES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.journalEntriesService.cancel(id, user);
  }
}

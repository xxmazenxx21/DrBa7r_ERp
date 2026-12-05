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

@Controller('journal-entries')
export class JournalEntriesController {
  constructor(private readonly journalEntriesService: JournalEntriesService) {}

  @Post()
  @Permissions(P.JOURNAL_ENTRIES_CREATE)
  create(
    @Body() dto: CreateJournalEntryDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.journalEntriesService.create(dto, userId);
  }

  @Get()
  @Permissions(P.JOURNAL_ENTRIES_VIEW)
  findAll(@Query() query: JournalEntryQueryDto) {
    return this.journalEntriesService.findAll(query);
  }

  @Get(':id')
  @Permissions(P.JOURNAL_ENTRIES_VIEW)
  findOne(@Param('id') id: string) {
    return this.journalEntriesService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.JOURNAL_ENTRIES_CREATE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateJournalEntryDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.journalEntriesService.update(id, dto, userId);
  }

  @Delete(':id')
  @Permissions(P.JOURNAL_ENTRIES_CREATE)
  remove(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.journalEntriesService.remove(id, userId);
  }

  @Post(':id/post')
  @Permissions(P.JOURNAL_ENTRIES_POST)
  post(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.journalEntriesService.post(id, userId);
  }

  @Post(':id/cancel')
  @Permissions(P.JOURNAL_ENTRIES_CANCEL)
  cancel(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.journalEntriesService.cancel(id, userId);
  }
}

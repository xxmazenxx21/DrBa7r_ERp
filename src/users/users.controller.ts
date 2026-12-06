import {
  Ip,
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { LoginUserDto } from './dto/login.user.dto';
import { Public } from '../decorators/public.decorator';
import { Permissions } from '../decorators/permissions.decorator';
import { P } from '../utils/permissions/permissions';
import { AuthService } from '../auth/auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
  ) {}

  @Post()
  @Permissions(P.USERS_MANAGE)
  create(@Body() createUserDto: CreateUserDto, @CurrentUser() user: AuthUser) {
    return this.usersService.create(createUserDto, user);
  }

  // Same as POST /auth/login.
  @Post('/login')
  @Public()
  login(@Body() loginUserDto: LoginUserDto, @Ip() ip: string) {
    return this.authService.login(loginUserDto, ip);
  }

  @Get()
  @Permissions(P.USERS_MANAGE)
  findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  @Permissions(P.USERS_MANAGE)
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  @Permissions(P.USERS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.update(id, updateUserDto, user);
  }

  @Delete(':id')
  @Permissions(P.USERS_MANAGE)
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.usersService.remove(id, user);
  }
}

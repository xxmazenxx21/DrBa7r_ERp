import { Controller, Post, Body, Get, Patch, Ip } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { Public } from '../decorators/public.decorator';
import { AnyUser } from '../decorators/permissions.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import type { AuthUser } from '../guards/auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('/login')
  @Public()
  login(@Body() loginDto: LoginDto, @Ip() ip: string) {
    return this.authService.login(loginDto, ip);
  }

  // The logged-in user (the same "user" object as login), e.g. after a page refresh.
  @Get('/me')
  @AnyUser()
  me(@CurrentUser() user: AuthUser) {
    return this.authService.me(user);
  }

  // Any logged-in user changes their OWN password (the current one is required).
  // The token in use stays valid.
  @Patch('/password')
  @AnyUser()
  changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.authService.changePassword(user, dto);
  }
}

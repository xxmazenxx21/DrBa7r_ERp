import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { LoginDto } from './dto/login.dto';
import { PrismaService } from '../prisma/prisma.service';
import { comparePassword } from '../utils/hash/hash';
import { ok } from '../utils/response/response';
import type { AuthUser, JwtPayload } from '../guards/auth.guard';
import { authUserSelect, authUserView, toAuthUser } from './auth-user';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  /** Used by both POST /auth/login and POST /users/login. */
  async login(loginDto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { username: loginDto.username },
      select: { ...authUserSelect, password: true, deletedAt: true },
    });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await comparePassword(
      loginDto.password,
      user.password,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginDate: new Date() },
    });

    // Only who the user is: the role and its permissions are read from the DB
    // on every request (AuthGuard), so a changed role / a deleted user applies at once.
    const payload: JwtPayload = { sub: user.id, username: user.username };

    return ok('Logged in successfully', {
      access_token: await this.jwtService.signAsync(payload),
      user: authUserView(toAuthUser(user)),
    });
  }

  /** GET /auth/me: the user AuthGuard already read for this request (no extra query). */
  me(user: AuthUser) {
    return ok('User returned successfully', authUserView(user));
  }
}

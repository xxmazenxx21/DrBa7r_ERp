import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { LoginDto } from './dto/login.dto';
import { PrismaService } from '../prisma/prisma.service';
import { comparePassword, hashPassword } from '../utils/hash/hash';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ok } from '../utils/response/response';
import type { AuthUser, JwtPayload } from '../guards/auth.guard';
import { authUserSelect, authUserView, toAuthUser } from './auth-user';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../../generated/prisma/enums.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Used by both POST /auth/login and POST /users/login.
   * Audit (no tx, this.prisma): LOGIN on success; LOGIN_FAILED on a wrong
   * password (userId set) or an unknown / deleted username (userId null for
   * an unknown one), username = the typed one (first 50 characters).
   */
  async login(loginDto: LoginDto, ip: string | null = null) {
    const user = await this.prisma.user.findUnique({
      where: { username: loginDto.username },
      select: { ...authUserSelect, password: true, deletedAt: true },
    });

    const loginFailed = async () => {
      await this.audit.log(this.prisma, {
        user: user ? toAuthUser(user) : null,
        username: loginDto.username,
        action: AuditAction.LOGIN_FAILED,
        entityType: 'User',
        entityId: user?.id ?? null,
        entityCode: user?.username ?? null,
        branchId: user?.branchId ?? null,
        ip,
      });
      return new UnauthorizedException('Invalid credentials');
    };

    if (!user || user.deletedAt) {
      throw await loginFailed();
    }

    const isPasswordValid = await comparePassword(
      loginDto.password,
      user.password,
    );
    if (!isPasswordValid) {
      throw await loginFailed();
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginDate: new Date() },
    });
    await this.audit.log(this.prisma, {
      user: toAuthUser(user),
      action: AuditAction.LOGIN,
      entityType: 'User',
      entityId: user.id,
      entityCode: user.username,
      branchId: user.branchId,
      ip,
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

  /**
   * PATCH /auth/password: the logged-in user changes their own password.
   * Wrong currentPassword -> 400 field currentPassword; the same password
   * again -> 400 field newPassword. Stored hashed; the current token stays valid.
   */
  async changePassword(actor: AuthUser, dto: ChangePasswordDto) {
    const userId = actor.sub;
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { password: true },
    });
    if (!user) throw new UnauthorizedException(); // deleted meanwhile
    if (!(await comparePassword(dto.currentPassword, user.password))) {
      throw new BadRequestException(
        errorBody(
          400,
          'Current password is incorrect',
          ErrorCode.BAD_REQUEST,
          'currentPassword',
        ),
      );
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException(
        errorBody(
          400,
          'newPassword must be different from the current password',
          ErrorCode.BAD_REQUEST,
          'newPassword',
        ),
      );
    }
    const password = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { password } });
      await this.audit.log(tx, {
        user: actor,
        action: AuditAction.PASSWORD_CHANGE,
        entityType: 'User',
        entityId: userId,
        entityCode: actor.username,
        branchId: actor.branchId,
      });
    });
    return ok('Password changed successfully', null);
  }
}

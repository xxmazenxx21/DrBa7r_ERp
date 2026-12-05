import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthRequest, AuthUser } from '../guards/auth.guard';

/**
 * The logged-in user, read from the DB by AuthGuard on every request
 * (request.user = an AuthUser: id, username, branchId, role, permissions ...).
 * `sub` is still the user's id, so @CurrentUser('sub') keeps working.
 *
 * Use it for createdBy / postedBy. NEVER take the user id from the body.
 *
 * @example
 * me(@CurrentUser() user: AuthUser)                                    // the whole AuthUser
 * create(@Body() dto: CreateXDto, @CurrentUser('sub') userId: string) // only the id
 */
export const CurrentUser = createParamDecorator(
  (field: keyof AuthUser | undefined, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest<AuthRequest>().user;
    return field ? user?.[field] : user;
  },
);

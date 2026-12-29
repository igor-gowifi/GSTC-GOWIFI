import { COOKIE_NAME } from '@shared/const';
import { getSessionCookieOptions } from '../_core/cookies';
import { publicProcedure, router } from '../_core/trpc';
import { authRequest } from '../authClient';

export const authRouter = router({
  me: publicProcedure.query(({ ctx }) => {
    if (!ctx.user) return null;
    const { openId, email, name, role } = ctx.user;
    return { uid: openId, email, name, role };
  }),
  logout: publicProcedure.mutation(async ({ ctx }) => {
    await authRequest('logout', ctx.req);
    ctx.res.clearCookie(COOKIE_NAME, getSessionCookieOptions(ctx.req));
    return { success: true };
  }),
});

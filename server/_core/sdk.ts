import type { Request } from 'express';
import { ForbiddenError } from '@shared/_core/errors';
import { authRequest, sessionToken, type Account } from '../authClient';

export const sdk = {
  async authenticateRequest(req: Request) {
    if (!sessionToken(req)) throw ForbiddenError('Sessão ausente.');
    const user = await authRequest<Account>('session', req);
    return {
      openId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: new Date(user.created_at),
      updatedAt: new Date(user.updated_at),
      lastSignedIn: new Date(user.last_sign_in_at || user.created_at),
      loginMethod: 'email',
    };
  },
};

import type { Express, Request, Response } from 'express';
import { COOKIE_NAME } from '@shared/const';
import { authRequest, type Account } from './authClient';
import { getSessionCookieOptions } from './_core/cookies';
import { insertAuditLog } from './db';

async function audit(user: Account, login: boolean) {
  const now = new Date();
  await insertAuditLog({
    timestamp: now.getTime(),
    data_formatada: now.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    usuario: user.email,
    usuario_nome: user.name,
    acao: login ? 'USUARIO_LOGADO' : 'USUARIO_DESLOGADO',
    descricao: user.name + (login ? ' fez login no sistema' : ' fez logout'),
    tipo_documento: 'login',
    id_documento: user.id,
  }).catch(() => console.error('Falha ao registrar evento de sessão.'));
}

export function registerAuthRoutes(app: Express) {
  app.post('/api/auth/:action', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json') || req.get('sec-fetch-site') === 'cross-site') {
      res.sendStatus(403);
      return;
    }
    const action = req.params.action;
    try {
      if (action === 'login') {
        const result = await authRequest<{ token: string; user: Account } | { mustChange: true }>('login', req, req.body);
        if ('mustChange' in result) {
          res.json(result);
          return;
        }
        res.cookie(COOKIE_NAME, result.token, { ...getSessionCookieOptions(req), maxAge: 24 * 60 * 60 * 1000 });
        await audit(result.user, true);
        res.json({ user: { id: result.user.id } });
        return;
      }
      if (action === 'logout') {
        const user = await authRequest<Account>('session', req).catch(() => null);
        await authRequest('logout', req);
        res.clearCookie(COOKIE_NAME, getSessionCookieOptions(req));
        if (user) await audit(user, false);
        res.sendStatus(204);
        return;
      }
      if (action === 'activity') {
        await authRequest('activity', req);
        res.sendStatus(204);
        return;
      }
      if (action === 'reset') {
        await authRequest('reset', req, req.body);
        res.clearCookie(COOKIE_NAME, getSessionCookieOptions(req));
        res.json({ success: true });
        return;
      }
      res.sendStatus(404);
    } catch (error) {
      if (error instanceof Error && 'status' in error && typeof error.status === 'number') {
        res.status(error.status).json({ message: error.message });
      } else res.status(503).json({ message: 'Autenticação indisponível.' });
    }
  });
}

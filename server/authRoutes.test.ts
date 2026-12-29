import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import { registerAuthRoutes } from './authRoutes';

const { authRequest, insertAuditLog } = vi.hoisted(() => ({ authRequest: vi.fn(), insertAuditLog: vi.fn().mockResolvedValue(undefined) }));
vi.mock('./authClient', () => ({ authRequest }));
vi.mock('./db', () => ({ insertAuditLog }));

describe('Autenticação do DEV', () => {
  it('só cria uma sessão após a troca da senha temporária e registra o usuário autenticado', async () => {
    const app = express();
    app.use(express.json());
    registerAuthRoutes(app);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Endereço inválido');
    const login = () => fetch('http://127.0.0.1:' + address.port + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    try {
      authRequest.mockResolvedValueOnce({ mustChange: true });
      const first = await login();
      expect(first.headers.get('set-cookie')).toBeNull();
      expect(insertAuditLog).not.toHaveBeenCalled();
      authRequest.mockResolvedValueOnce({ token: 'test-session', user: { id: '1', email: 'user@example.org', name: 'Teste' } });
      const second = await login();
      expect(second.headers.get('set-cookie')).toContain('HttpOnly');
      expect(await second.json()).toEqual({ user: { id: '1' } });
      expect(insertAuditLog).toHaveBeenCalledWith(expect.objectContaining({ acao: 'USUARIO_LOGADO', id_documento: '1' }));
    } finally { server.close(); }
  });
});

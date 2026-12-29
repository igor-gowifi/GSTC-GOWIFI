import type { Request } from 'express';
import { COOKIE_NAME } from '@shared/const';

export type Account = {
  id: string;
  email: string;
  name: string;
  role: 'adminmaster' | 'admin' | 'analista' | 'tecnico';
  created_at: string;
  updated_at: string;
  last_sign_in_at: string | null;
  must_change?: boolean;
};

export function sessionToken(req: Request) {
  const match = req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + COOKIE_NAME + '=([a-zA-Z0-9_-]{43})(?:;|$)'));
  return match?.[1] ?? '';
}

export async function authRequest<T>(operation: string, req: Request, payload?: unknown): Promise<T> {
  const { AUTH_API_URL, AUTH_API_TOKEN } = process.env;
  if (!AUTH_API_URL || !AUTH_API_TOKEN) throw new Error('Autenticação indisponível.');
  const response = await fetch(AUTH_API_URL + '/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + AUTH_API_TOKEN },
    body: JSON.stringify({ operation, token: sessionToken(req), payload }),
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message), { status: response.status });
  return result;
}

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';
import { digest, hashPassword, newToken, verifyPassword } from './credentials';

const application = 'gstc-dev';
const email = z.string().trim().toLowerCase().pipe(z.email());
const password = z.string().min(8).max(256);
const name = z.string().trim().min(1).max(200);
const role = z.enum(['adminmaster', 'admin', 'analista', 'tecnico']);
const accountInput = z.object({ name, email, role, password: password.optional() });
const accountId = z.uuid();

export class AuthError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const invalidSession = () => new AuthError('Sessão expirada. Entre novamente.', 401);
const invalidPassword = () => new AuthError('E-mail ou senha inválidos.', 401);

async function session(token: string, activity = false) {
  if (!token) throw invalidSession();
  if (activity) {
    await db`
      UPDATE sessions SET last_activity = now()
      WHERE digest = ${digest(token)} AND application = ${application}
        AND last_activity > now() - interval '1 hour'
    `;
  }
  const [user] = await db`
    SELECT a.id, a.email, a.name, r.role, a.created_at, a.updated_at, a.last_sign_in_at
    FROM sessions s JOIN accounts a ON a.id = s.account_id
    JOIN access_roles r ON r.account_id = a.id AND r.application = s.application
    WHERE s.digest = ${digest(token)} AND s.application = ${application}
      AND s.last_activity > now() - interval '1 hour' AND NOT a.disabled AND NOT a.must_change
  `;
  if (!user) throw invalidSession();
  return user;
}

async function login(payload: unknown) {
  const input = z.object({ email, password: z.string().max(256), newPassword: password.optional() }).parse(payload);
  const [user] = await db`
    SELECT a.id, a.password_hash, a.must_change FROM accounts a
    JOIN access_roles r ON r.account_id = a.id AND r.application = ${application}
    WHERE a.email = ${input.email} AND NOT a.disabled
  `;
  if (!await verifyPassword(input.password, user?.password_hash ?? null)) throw invalidPassword();
  if (user.must_change && !input.newPassword) return { mustChange: true };
  if (user.must_change && input.newPassword === input.password) {
    throw new AuthError('Escolha uma senha diferente da senha temporária.');
  }
  const replacement = user.must_change ? await hashPassword(input.newPassword!) : user.password_hash;
  const token = newToken();
  await db.begin(async transaction => {
    const tx = transaction as unknown as typeof db;
    const result = await tx`
      UPDATE accounts SET password_hash = ${replacement}, must_change = false, last_sign_in_at = now(),
        updated_at = CASE WHEN must_change THEN now() ELSE updated_at END
      WHERE id = ${user.id} AND password_hash = ${user.password_hash} AND NOT disabled
    `;
    if (!result.count) throw invalidPassword();
    if (user.must_change) await tx`DELETE FROM password_resets WHERE account_id = ${user.id}`;
    await tx`DELETE FROM sessions WHERE account_id = ${user.id} AND last_activity <= now() - interval '1 hour'`;
    await tx`INSERT INTO sessions (digest, account_id, application) VALUES (${digest(token)}, ${user.id}, ${application})`;
  });
  return { token, user: await session(token) };
}

async function reset(payload: unknown) {
  const input = z.object({ token: z.string().length(43), password }).parse(payload);
  const hash = await hashPassword(input.password);
  await db.begin(async transaction => {
    const tx = transaction as unknown as typeof db;
    const [record] = await tx`
      DELETE FROM password_resets WHERE digest = ${digest(input.token)} AND expires_at > now() RETURNING account_id
    `;
    if (!record) throw new AuthError('Link inválido ou expirado.');
    const result = await tx`
      UPDATE accounts SET password_hash = ${hash}, must_change = false, updated_at = now()
      WHERE id = ${record.account_id} AND NOT disabled
    `;
    if (!result.count) throw new AuthError('Conta indisponível.');
    await tx`DELETE FROM sessions WHERE account_id = ${record.account_id}`;
  });
  return { success: true };
}

async function verifyCurrentPassword(id: string, currentPassword: string) {
  const [user] = await db`SELECT password_hash FROM accounts WHERE id = ${id} AND NOT disabled`;
  if (!await verifyPassword(currentPassword, user?.password_hash ?? null)) {
    throw new AuthError('Senha atual incorreta.');
  }
  return user.password_hash;
}

export async function execute(operation: string, token: string, payload: unknown) {
  if (operation === 'login') return login(payload);
  if (operation === 'reset') return reset(payload);
  if (operation === 'logout') {
    if (token) await db`DELETE FROM sessions WHERE digest = ${digest(token)} AND application = ${application}`;
    return { success: true };
  }

  const actor = await session(token, operation === 'activity');
  if (operation === 'session' || operation === 'activity') return actor;
  if (operation === 'verifyPassword') {
    await verifyCurrentPassword(actor.id, z.string().max(256).parse(payload));
    return { success: true };
  }
  if (operation === 'profile') {
    const input = z.object({ name, password: password.optional(), currentPassword: z.string().max(256).optional() }).parse(payload);
    const previous = input.password ? await verifyCurrentPassword(actor.id, input.currentPassword ?? '') : null;
    const replacement = input.password ? await hashPassword(input.password) : null;
    await db.begin(async transaction => {
      const tx = transaction as unknown as typeof db;
      const result = await tx`
        UPDATE accounts SET name = ${input.name}, updated_at = now(), password_hash = coalesce(${replacement}, password_hash)
        WHERE id = ${actor.id} AND NOT disabled AND (${previous}::text IS NULL OR password_hash = ${previous})
      `;
      if (!result.count) throw invalidSession();
      if (replacement) {
        await tx`DELETE FROM sessions WHERE account_id = ${actor.id} AND digest <> ${digest(token)}`;
        await tx`DELETE FROM password_resets WHERE account_id = ${actor.id}`;
      }
    });
    return { success: true };
  }

  const master = actor.role === 'adminmaster';
  if (operation === 'directory' || operation === 'users') {
    if (operation === 'users' && !master && actor.role !== 'admin') throw new AuthError('Acesso negado.', 403);
    return await db`
      SELECT a.id, a.email, a.name, r.role, a.created_at, a.updated_at, a.last_sign_in_at, a.must_change
      FROM accounts a JOIN access_roles r ON r.account_id = a.id
      WHERE r.application = ${application} AND NOT a.disabled ORDER BY a.name
    `;
  }
  if (!master && actor.role !== 'admin') throw new AuthError('Acesso negado.', 403);

  if (operation === 'create') {
    const input = accountInput.extend({ password }).parse(payload);
    if (!master && input.role === 'adminmaster') throw new AuthError('Acesso negado.', 403);
    const id = randomUUID();
    const hash = await hashPassword(input.password);
    await db.begin(async transaction => {
      const tx = transaction as unknown as typeof db;
      await tx`INSERT INTO accounts (id,email,name,password_hash) VALUES (${id},${input.email},${input.name},${hash})`;
      await tx`INSERT INTO access_roles (account_id, application, role) VALUES (${id},${application},${input.role})`;
    });
    return { id };
  }

  const id = accountId.parse((payload as { id: string }).id);
  const [target] = await db`
    SELECT a.id, a.name, a.email, r.role FROM accounts a JOIN access_roles r ON a.id = r.account_id
    WHERE a.id = ${id} AND r.application = ${application} AND NOT a.disabled
  `;
  if (!target) throw new AuthError('Usuário não encontrado.', 404);
  if (!master && target.role === 'adminmaster') throw new AuthError('Acesso negado.', 403);
  if (operation === 'resetLink') {
    if (!master) throw new AuthError('Acesso negado.', 403);
    const resetToken = newToken();
    await db`
      INSERT INTO password_resets (digest, account_id, expires_at)
      VALUES (${digest(resetToken)}, ${id}, now() + interval '30 minutes')
      ON CONFLICT (account_id) DO UPDATE SET digest = excluded.digest, expires_at = excluded.expires_at
    `;
    return { token: resetToken };
  }
  if (operation === 'update' || operation === 'delete') {
    const input = operation === 'update' ? accountInput.parse(payload) : null;
    if (!master && (input?.role === 'adminmaster' || input?.password)) throw new AuthError('Acesso negado.', 403);
    if (id === actor.id && (!input || input.role !== actor.role)) throw new AuthError('Não é possível remover o próprio acesso.');
    const hash = input?.password ? await hashPassword(input.password) : null;
    await db.begin(async transaction => {
      const tx = transaction as unknown as typeof db;
      if (!input) {
        await tx`DELETE FROM access_roles WHERE account_id = ${id} AND application = ${application}`;
      } else {
        await tx`
          UPDATE accounts SET email = ${input.email}, name = ${input.name}, updated_at = now(),
          password_hash = coalesce(${hash}, password_hash), must_change = CASE WHEN ${hash}::text IS NULL THEN must_change ELSE true END
          WHERE id = ${id}
        `;
        await tx`UPDATE access_roles SET role = ${input.role} WHERE account_id = ${id} AND application = ${application}`;
      }
      if (!input || hash || input.role !== target.role || input.email !== target.email) {
        await tx`DELETE FROM sessions WHERE account_id = ${id}`;
        await tx`DELETE FROM password_resets WHERE account_id = ${id}`;
      }
    });
    return target;
  }
  throw new AuthError('Operação inválida.');
}

import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { db, initialize } from './db';
import { hashPassword } from './credentials';

const accounts = z.array(z.object({
  id: z.uuid(),
  name: z.string().trim().min(1),
  email: z.email().transform(value => value.trim().toLowerCase()),
  role: z.enum(['adminmaster', 'admin', 'analista', 'tecnico']),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
  last_sign_in_at: z.iso.datetime({ offset: true }).nullable(),
  disabled: z.boolean(),
})).min(1);

async function migrate() {
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const rows = accounts.parse(payload.accounts);
  const password = z.string().min(8).parse(payload.password);
  if (!rows.some(row => row.role === 'adminmaster' && !row.disabled)) throw new Error('Admin Master ausente');
  await initialize();
  await db.begin(async transaction => {
    const tx = transaction as unknown as typeof db;
    for (const { role, ...user } of rows) {
      await tx`INSERT INTO accounts ${tx({ ...user, password_hash: await hashPassword(password) })} ON CONFLICT (id) DO NOTHING`;
      await tx`
        INSERT INTO access_roles (account_id, application, role)
        VALUES (${user.id}, 'gstc-dev', ${role}) ON CONFLICT DO NOTHING
      `;
    }
    const [result] = await tx`
      SELECT count(*)::int AS total FROM accounts a JOIN access_roles r ON a.id = r.account_id
      WHERE r.application = 'gstc-dev' AND a.id IN ${tx(rows.map(user => user.id))}
    `;
    if (result.total !== rows.length) throw new Error('Importação incompleta');
  });
  console.log('Contas conferidas:', rows.length);
}

migrate().catch(error => {
  console.error('Falha na importação:', error.code || error.name);
  process.exitCode = 1;
}).finally(() => db.end());

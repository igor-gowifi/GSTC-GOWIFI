import { z } from 'zod';
import { logAuditEvent } from '../auditHelper';
import { authRequest, type Account } from '../authClient';
import { router, adminProcedure, adminMasterProcedure } from '../_core/trpc';

const fields = z.object({
  email: z.email(),
  name: z.string().trim().min(1),
  role: z.enum(['adminmaster', 'admin', 'analista']),
  password: z.string().min(8).max(256),
});

export const usuariosRouter = router({
  list: adminProcedure.query(async ({ ctx }) => {
    const accounts = await authRequest<Account[]>('users', ctx.req);
    return accounts.map(user => ({ ...user, uid: user.id, login_method: 'email' }));
  }),
  create: adminProcedure.input(fields).mutation(async ({ input, ctx }) => {
    const created = await authRequest<{ id: string }>('create', ctx.req, input);
    await logAuditEvent({
      usuario: ctx.user.email, usuarioNome: ctx.user.name,
      acao: 'create', descricao: 'Usuário criado: ' + input.email,
      tipoDocumento: 'usuario', idDocumento: created.id,
      dadosDepois: { email: input.email, role: input.role },
    });
    return created;
  }),
  update: adminProcedure.input(fields.extend({ id: z.uuid(), password: fields.shape.password.optional() }))
    .mutation(async ({ input, ctx }) => {
      const previous = await authRequest<Account>('update', ctx.req, input);
      await logAuditEvent({
        usuario: ctx.user.email, usuarioNome: ctx.user.name,
        acao: 'update', descricao: 'Usuário atualizado: ' + input.email,
        tipoDocumento: 'usuario', idDocumento: input.id,
        dadosAntes: { email: previous.email, role: previous.role },
        dadosDepois: { email: input.email, role: input.role },
      });
      return { success: true };
    }),
  delete: adminProcedure.input(z.object({ id: z.uuid() })).mutation(async ({ input, ctx }) => {
    const previous = await authRequest<Account>('delete', ctx.req, input);
    await logAuditEvent({
      usuario: ctx.user.email, usuarioNome: ctx.user.name,
      acao: 'delete', descricao: 'Acesso removido: ' + previous.email,
      tipoDocumento: 'usuario', idDocumento: input.id,
      dadosAntes: { email: previous.email, role: previous.role },
    });
    return { success: true };
  }),
  resetLink: adminMasterProcedure.input(z.object({ id: z.uuid() })).mutation(async ({ input, ctx }) => {
    const result = await authRequest<{ token: string }>('resetLink', ctx.req, input);
    await logAuditEvent({
      usuario: ctx.user.email, usuarioNome: ctx.user.name,
      acao: 'update', descricao: 'Link de redefinição de senha gerado',
      tipoDocumento: 'usuario', idDocumento: input.id,
    });
    return result;
  }),
});

import { logAuditEvent } from '../auditHelper';
import { authRequest } from '../authClient';
import { protectedProcedure, router } from '../_core/trpc';
import { z } from 'zod';

export const profileRouter = router({
  getProfile: protectedProcedure.query(({ ctx }) => ({
    id: ctx.user.openId,
    name: ctx.user.name,
    email: ctx.user.email,
    role: ctx.user.role,
  })),
  updateProfile: protectedProcedure.input(z.object({
    name: z.string().trim().min(1),
    password: z.string().min(8).max(256).optional(),
    currentPassword: z.string().max(256).optional(),
  })).mutation(async ({ ctx, input }) => {
    await authRequest('profile', ctx.req, input);
    await logAuditEvent({
      usuario: ctx.user.email, usuarioNome: input.name,
      acao: 'update', descricao: 'Perfil atualizado',
      tipoDocumento: 'usuario', idDocumento: ctx.user.openId,
    });
    return { success: true };
  }),
  validatePassword: protectedProcedure.input(z.object({ currentPassword: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      await authRequest('verifyPassword', ctx.req, input.currentPassword);
      return { success: true };
    }),
});

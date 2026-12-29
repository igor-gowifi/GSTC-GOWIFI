import { getAuditLogs, insertAuditLog } from '../db';
import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";

export const auditRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    // Only adminmaster and admin can list audit logs
    if (ctx.user?.role !== 'adminmaster' && ctx.user?.role !== 'admin') {
      throw new Error('Voce nao tem permissao para acessar os logs de auditoria');
    }

    try {
      return await getAuditLogs();
    } catch (error) {
      console.error('Erro ao listar audit logs:', error);
      throw error;
    }
  }),

  log: protectedProcedure
    .input(
      z.object({
        usuario: z.string(),
        usuarioNome: z.string().optional(),
        acao: z.string(),
        descricao: z.string(),
        tipoDocumento: z.enum(['tecnico', 'solicitacao', 'login']),
        idDocumento: z.string(),
        dadosAntes: z.record(z.string(), z.any()).optional(),
        dadosDepois: z.record(z.string(), z.any()).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      try {
        // Usar GMT-3 (timezone do Brasil)
        const agora = new Date();
        const offsetGMT3 = -3 * 60 * 60 * 1000; // GMT-3 em milissegundos
        const timestamp = agora.getTime() + agora.getTimezoneOffset() * 60 * 1000 + offsetGMT3;
        const dataFormatada = new Date(timestamp).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

        await insertAuditLog({
          timestamp,
          data_formatada: dataFormatada,
          usuario: input.usuario,
          usuario_nome: input.usuarioNome ?? null,
          acao: input.acao,
          descricao: input.descricao,
          tipo_documento: input.tipoDocumento,
          id_documento: input.idDocumento,
          dados_antes: input.dadosAntes,
          dados_depois: input.dadosDepois,
        });

        console.log(`📝 [AUDIT] ${input.acao}: ${input.descricao}`);
        return { success: true, data: null };
      } catch (error) {
        console.error('Erro ao registrar audit log:', error);
        return { success: false, error: String(error) };
      }
    }),
});

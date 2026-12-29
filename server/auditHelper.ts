import { insertAuditLog } from './db';

export interface AuditLogInput {
  usuario: string;
  usuarioNome?: string | null;
  acao: 'create' | 'update' | 'delete' | 'login' | 'logout' | 'create_equipamentos' | 'update_equipamentos' | 'update_equipment_return';
  descricao: string;
  tipoDocumento: 'usuario' | 'tecnico' | 'solicitacao' | 'login' | 'equipamento' | 'equipamento_historico';
  idDocumento: string;
  dadosAntes?: Record<string, any>;
  dadosDepois?: Record<string, any>;
}

export async function logAuditEvent(input: AuditLogInput): Promise<void> {
  try {
    console.log('[AUDIT] logAuditEvent called with:', { usuario: input.usuario, acao: input.acao });
    // Usar GMT-3 (timezone do Brasil)
    const agora = new Date();
    const offsetGMT3 = -3 * 60 * 60 * 1000; // GMT-3 em milissegundos
    const timestamp = agora.getTime() + agora.getTimezoneOffset() * 60 * 1000 + offsetGMT3;
    const dataFormatada = new Date(timestamp).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

    console.log('[AUDIT] Inserting into audit_logs:', { usuario: input.usuario, acao: input.acao, timestamp });
    await insertAuditLog({
      timestamp,
      data_formatada: dataFormatada,
      usuario: input.usuario,
      usuario_nome: input.usuarioNome || input.usuario,
      acao: input.acao,
      descricao: input.descricao,
      tipo_documento: input.tipoDocumento === 'usuario' ? 'login' : input.tipoDocumento,
      id_documento: input.idDocumento,
      dados_antes: input.dadosAntes || null,
      dados_depois: input.dadosDepois || null,
    });
  } catch (error) {
    console.error('[AUDIT] Failed to log audit event:', error);
    // Don't throw - audit logging should not break the main operation
  }
}

export function buildAuditDescription(
  action: 'create' | 'update' | 'delete',
  entityType: string,
  entityName: string,
  userName: string
): string {
  const actionText = {
    create: 'criou',
    update: 'atualizou',
    delete: 'deletou',
  }[action];

  return `${userName} ${actionText} ${entityType}: ${entityName}`;
}

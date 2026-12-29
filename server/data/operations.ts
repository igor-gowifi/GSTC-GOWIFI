import { sql, type Transaction } from './postgres';
import { readPage } from './pages';
import { getSolicitacaoCalendarDate, isSolicitacaoAtrasada, overdueCreationLimit } from '../../shared/solicitacaoFilters';
import type { Solicitacao } from '../filterCoordinator';
import type { TechnicianRow } from '../db';
import type { UnifiSiteProfile } from '../routers/unifi';

type Row = Record<string, any>;
type ProfileInput = Omit<UnifiSiteProfile, 'id'>;

function profileRow(profile: ProfileInput) {
  return { ...profile, activeFields: sql.json(profile.activeFields), ssids: sql.json(profile.ssids) };
}

async function overdueOrders(userId: string, db: typeof sql = sql) {
  const rows = await db<Pick<Solicitacao, 'id' | 'solic_nome' | 'solic_status' | 'solic_data_atividade'>[]>`
    SELECT id, solic_nome, solic_status, solic_data_atividade
    FROM public.solicitacoes
    WHERE solic_ativo AND solic_atribuido_a = ${userId}
    ORDER BY solic_data_atividade ASC NULLS LAST, id
  `;
  const today = getSolicitacaoCalendarDate();
  return rows.filter(row => isSolicitacaoAtrasada(row.solic_status, row.solic_data_atividade, today));
}

export const operations = {
  readPage,
  async overdueOrders(userId: string) {
    return overdueOrders(userId);
  },
  async checkColumns(columns: string[]) {
    await sql`SELECT ${sql(columns)} FROM public.solicitacoes LIMIT 0`;
  },
  async assign(id: string, row: Row) {
    return sql.begin(async transaction => {
      const tx = transaction as unknown as Transaction;
      const userId = row.solic_atribuido_a ?? row.solic_agendamento_responsavel_id;
      if (userId) {
        await tx`INSERT INTO auth.users (id) VALUES (${userId}) ON CONFLICT (id) DO NOTHING`;
      }
      const [updated] = await tx`
        UPDATE public.solicitacoes SET ${tx(row)} WHERE id = ${id} AND solic_ativo RETURNING *
      `;
      if (!updated) throw Object.assign(new Error('OS não encontrada.'), { code: 'NOT_FOUND' });
      return updated;
    });
  },
  async createOrder(row: Row) {
    return sql.begin(async transaction => {
      const tx = transaction as unknown as Transaction;
      // Serialize the check and insert for this responsible user only.
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${row.solic_atribuido_a}::text, 0))`;
      const overdue = await overdueOrders(row.solic_atribuido_a, transaction as unknown as typeof sql);
      if (overdue.length >= overdueCreationLimit) {
        throw Object.assign(new Error('Limite de solicitações atrasadas atingido.'), { code: 'OVERDUE_LIMIT' });
      }
      const users = [row.solic_atribuido_a];
      if (row.solic_agendamento_responsavel_id && row.solic_agendamento_responsavel_id !== users[0]) {
        users.push(row.solic_agendamento_responsavel_id);
      }
      // The VALUES builder expects one array of scalar values per UUID.
      await tx`INSERT INTO auth.users (id) VALUES ${tx(users.map(id => [id]))} ON CONFLICT (id) DO NOTHING`;
      const [created] = await tx`INSERT INTO public.solicitacoes ${tx(row)} RETURNING *`;
      return created;
    });
  },
  async listOrders() {
    return await sql<(Solicitacao & { tecnicos: Record<string, string> | null })[]>`
      SELECT s.*, CASE WHEN t.id IS NOT NULL THEN json_build_object(
        'id', t.id, 'tec_nome', t.tec_nome, 'tec_cpf', t.tec_cpf,
        'tec_telefone', t.tec_telefone, 'tec_empresa_parceira', t.tec_empresa_parceira
      ) END AS tecnicos
      FROM public.solicitacoes s
      LEFT JOIN public.tecnicos t ON t.id = s.solic_tecnico_id
      WHERE s.solic_ativo AND s.solic_status <> 'cancelada'
      ORDER BY s.solic_data_criacao DESC
    `;
  },
  async order(id: string) {
    const [row] = await sql<Solicitacao[]>`SELECT * FROM public.solicitacoes WHERE id = ${id}`;
    return row;
  },
  async orderAddress(id: string) {
    const [row] = await sql`
      SELECT solic_rua, solic_numero, solic_complemento, solic_bairro, solic_cidade, solic_uf, solic_cep
      FROM public.solicitacoes WHERE id = ${id}
    `;
    return row;
  },
  async technicianContact(id: string) {
    const [row] = await sql`
      SELECT tec_nome, tec_telefone, tec_cpf, tec_empresa_parceira
      FROM public.tecnicos WHERE id = ${id} AND tec_ativo
    `;
    return row;
  },
  async updateOrder(id: string, row: Row) {
    return await sql`UPDATE public.solicitacoes SET ${sql(row)} WHERE id = ${id} RETURNING *`;
  },
  async deactivateOrder(id: string) {
    return await sql`UPDATE public.solicitacoes SET solic_ativo = false WHERE id = ${id} RETURNING *`;
  },
  async technicians() {
    return await sql<TechnicianRow[]>`SELECT * FROM public.tecnicos WHERE tec_ativo ORDER BY tec_data_criacao DESC`;
  },
  async createTechnician(row: Row) {
    const [created] = await sql`INSERT INTO public.tecnicos ${sql(row)} RETURNING *`;
    return created;
  },
  async updateTechnician(id: string, row: Row) {
    const [updated] = await sql`UPDATE public.tecnicos SET ${sql(row)} WHERE id = ${id} RETURNING *`;
    return updated;
  },
  async deactivateTechnician(id: string) {
    await sql`UPDATE public.tecnicos SET tec_ativo = false WHERE id = ${id}`;
  },
  async insertAudit(log: Row) {
    const row = {
      ...log,
      id_documento: String(log.id_documento),
      dados_antes: log.dados_antes == null ? null : sql.json(log.dados_antes),
      dados_depois: log.dados_depois == null ? null : sql.json(log.dados_depois),
    };
    await sql`INSERT INTO public.audit_logs ${sql(row)}`;
  },
  async auditLogs(limit: number) {
    return await sql`SELECT * FROM public.audit_logs ORDER BY timestamp DESC LIMIT ${limit}`;
  },
  async equipmentByTechnician(id: string) {
    return await sql`
      SELECT * FROM public.tecnicos_equipamentos_historico
      WHERE tecnico_id = ${id} AND equip_ativo ORDER BY data_saida DESC
    `;
  },
  async equipmentHistory(status?: string) {
    return await sql`
      SELECT e.*, CASE WHEN t.id IS NOT NULL THEN
        json_build_object('id', t.id, 'tec_nome', t.tec_nome, 'tec_telefone', t.tec_telefone, 'tec_cpf', t.tec_cpf)
      END AS tecnicos
      FROM public.tecnicos_equipamentos_historico e
      LEFT JOIN public.tecnicos t ON t.id = e.tecnico_id
      WHERE e.equip_ativo ${status ? sql`AND e.status = ${status}` : sql``}
      ORDER BY e.data_saida DESC
    `;
  },
  async createEquipment(row: Row) {
    const [created] = await sql`INSERT INTO public.tecnicos_equipamentos_historico ${sql(row)} RETURNING *`;
    return created ?? null;
  },
  async updateEquipment(id: string, row: Row) {
    const [updated] = await sql`
      UPDATE public.tecnicos_equipamentos_historico SET ${sql(row)} WHERE id = ${id} RETURNING *
    `;
    return updated ?? null;
  },
  async deactivateEquipment(id: string) {
    await sql`UPDATE public.tecnicos_equipamentos_historico SET equip_ativo = false WHERE id = ${id}`;
  },
  async profiles() {
    return await sql<UnifiSiteProfile[]>`SELECT * FROM public.unifi_site_profiles ORDER BY id`;
  },
  async profile(id: number) {
    const [row] = await sql<UnifiSiteProfile[]>`SELECT * FROM public.unifi_site_profiles WHERE id = ${id}`;
    return row;
  },
  async saveProfile(profile: ProfileInput, id?: number) {
    await sql.begin(async transaction => {
      const tx = transaction as unknown as Transaction;
      if (profile.isDefault) {
        await tx`UPDATE public.unifi_site_profiles SET "isDefault" = false WHERE "isDefault"`;
      }
      if (id === undefined) {
        await tx`INSERT INTO public.unifi_site_profiles ${tx(profileRow(profile))}`;
      } else {
        const result = await tx`UPDATE public.unifi_site_profiles SET ${tx(profileRow(profile))} WHERE id = ${id}`;
        if (!result.count) throw new Error('Perfil de site não encontrado.');
      }
    });
  },
  async deleteProfile(id: number) {
    await sql`DELETE FROM public.unifi_site_profiles WHERE id = ${id}`;
  },
  async seedProfile(profile: ProfileInput) {
    return sql.begin(async transaction => {
      const tx = transaction as unknown as Transaction;
      await tx`LOCK TABLE public.unifi_site_profiles IN SHARE ROW EXCLUSIVE MODE`;
      const existing = await tx`SELECT id FROM public.unifi_site_profiles LIMIT 1`;
      if (existing.length) return false;
      await tx`INSERT INTO public.unifi_site_profiles ${tx(profileRow(profile))}`;
      return true;
    });
  },
};

import { TRPCError } from '@trpc/server';
import Fuse from 'fuse.js';
import { z } from 'zod';
import {
  canFilterByAssignee, canFilterByScheduler, getDateFieldFromSortBy, getSolicitacaoCalendarDate, getSolicitacaoStatusKey,
  solicitacaoDateFields, solicitacaoSearchOptions,
} from '../shared/solicitacaoFilters';
import { applyCoordinatedFilters, type Solicitacao } from './filterCoordinator';
import type { createSupabaseServerClient } from './supabaseUsers';

export const solicitacaoFilterInput = z.object({
  searchTerm: z.string().optional(),
  assigneeId: z.uuid().optional(),
  schedulerId: z.uuid().optional(),
  status: z.string().optional(),
  projeto: z.string().optional(),
  servico: z.string().optional(),
  cidade: z.string().optional(),
  uf: z.string().optional(),
  dia: z.enum(['hoje', 'ontem', 'amanha']).optional().or(z.literal('')),
  semana: z.enum(['esta-semana', 'semana-passada', 'semana-que-vem', '1a-semana', '2a-semana', '3a-semana', '4a-semana']).optional().or(z.literal('')),
  sortBy: z.string().optional(),
  mes: z.string().optional(),
  ano: z.string().optional(),
  empresaParceira: z.string().optional(),
  dataAtividadeStart: z.string().optional(),
  dataAtividadeEnd: z.string().optional(),
  dataCriacaoStart: z.string().optional(),
  dataCriacaoEnd: z.string().optional(),
  dataConclusaoStart: z.string().optional(),
  dataConclusaoEnd: z.string().optional(),
});

export const solicitacaoExportInput = solicitacaoFilterInput.extend({
  scope: z.enum(['all', 'filtered', 'period']).optional(),
  campoData: z.enum(solicitacaoDateFields).optional(),
  dataInicial: z.iso.date().optional(),
  dataFinal: z.iso.date().optional(),
}).refine(
  input => input.scope !== 'period' || Boolean(input.dataInicial || input.dataFinal),
  { message: 'Informe pelo menos uma data para exportar por período.' },
).refine(
  ({ dataInicial, dataFinal }) => !dataInicial || !dataFinal || dataInicial <= dataFinal,
  { message: 'A data inicial deve ser anterior ou igual à data final.', path: ['dataFinal'] },
).refine(
  ({ dataInicial, dataFinal }) => {
    const today = getSolicitacaoCalendarDate();
    return (!dataInicial || dataInicial <= today) && (!dataFinal || dataFinal <= today);
  },
  { message: 'A data inicial e a data final devem ser de hoje ou anteriores.' },
);

type FilterInput = z.infer<typeof solicitacaoFilterInput>;
type ExportInput = z.infer<typeof solicitacaoExportInput>;
type Supabase = ReturnType<typeof createSupabaseServerClient>;

const sortColumns = new Map([
  ['data-criacao', 'solic_data_criacao'],
  ['data-atividade', 'solic_data_atividade'],
  ['data-conclusao', 'solic_data_conclusao'],
  ['status', 'solic_status'],
  ['projeto', 'solic_projeto'],
  ['operadora', 'solic_operadora'],
  ['ticket', 'solic_ticket_freshdesk'],
]);

const exportColumns = [
  'id', 'solic_nome', 'solic_projeto', 'solic_servico', 'solic_operadora', 'solic_freshdesk',
  'solic_contato_local', 'solic_rua', 'solic_numero', 'solic_complemento', 'solic_bairro',
  'solic_cidade', 'solic_uf', 'solic_cep', 'solic_latitude', 'solic_longitude',
  'solic_data_criacao', 'solic_data_atividade', 'solic_hora_atividade', 'solic_data_conclusao',
  'solic_horario_chegada', 'solic_horario_liberacao', 'solic_horario_termino', 'solic_status',
  'solic_faturamento', 'solic_tecnico_nome', 'solic_tecnico_cpf', 'solic_tecnico_telefone',
  'solic_empresa_parceira', 'solic_observacoes',
].join(',');

export function assertSolicitacaoFilterAccess(input: FilterInput, role: string | undefined) {
  if ((input.assigneeId && !canFilterByAssignee(role)) || (input.schedulerId && !canFilterByScheduler(role))) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Este filtro não está disponível para o seu perfil.' });
  }
}

export function buildSolicitacaoFilterQuery(supabase: Supabase, input: FilterInput, columns = '*') {
  const select = input.empresaParceira ? `${columns},tecnicos:solic_tecnico_id(tec_empresa_parceira)` : columns;
  let query = supabase.from('solicitacoes').select(select).eq('solic_ativo', true);

  if (input.assigneeId) query = query.eq('solic_atribuido_a', input.assigneeId);
  if (input.schedulerId) query = query.eq('solic_agendamento_responsavel_id', input.schedulerId);
  if (input.projeto) query = query.ilike('solic_projeto', input.projeto);
  if (input.servico) query = query.ilike('solic_servico', input.servico);
  if (input.cidade) query = query.eq('solic_cidade', input.cidade);
  if (input.uf) query = query.eq('solic_uf', input.uf);

  if (input.dataAtividadeStart) query = query.gte('solic_data_atividade', input.dataAtividadeStart);
  if (input.dataAtividadeEnd) query = query.lte('solic_data_atividade', input.dataAtividadeEnd);
  if (input.dataCriacaoStart) query = query.gte('solic_data_criacao', input.dataCriacaoStart);
  if (input.dataCriacaoEnd) query = query.lte('solic_data_criacao', input.dataCriacaoEnd);
  if (input.dataConclusaoStart) query = query.gte('solic_data_conclusao', input.dataConclusaoStart);
  if (input.dataConclusaoEnd) query = query.lte('solic_data_conclusao', input.dataConclusaoEnd);

  const sort = /^(.*)-(asc|desc)$/.exec(input.sortBy ?? '');
  const column = sort && sortColumns.get(sort[1]);
  const ascending = Boolean(column && sort?.[2] === 'asc');
  return query.order(column || 'solic_data_criacao', { ascending }).order('id', { ascending });
}

export function getSolicitacaoEmpresaParceira(row: {
  solic_empresa_parceira?: string | null;
  tecnicos?: { tec_empresa_parceira?: string | null } | null;
}) {
  return row.solic_empresa_parceira || row.tecnicos?.tec_empresa_parceira || '';
}

function filterPage(rows: Solicitacao[], filters: FilterInput) {
  const company = filters.empresaParceira;
  if (!company) return applyCoordinatedFilters(rows, filters);

  const matching = rows.filter(row => getSolicitacaoEmpresaParceira(row) === company);
  return applyCoordinatedFilters(matching, filters).map(row => ({
    ...row,
    solic_empresa_parceira: company,
  }));
}

function nextCalendarDay(date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

async function* iterateFilterPages(query: ReturnType<typeof buildSolicitacaoFilterQuery>, signal?: AbortSignal) {
  const pageSize = 1000;
  let offset = 0;
  while (!signal?.aborted) {
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (signal?.aborted) return;
    if (error) throw new Error(error.message);
    if (!data?.length) return;
    yield data;
    offset += data.length;
  }
}

export async function listSolicitacoesByFilters(supabase: Supabase, filters: FilterInput) {
  const rows: Solicitacao[] = [];
  for await (const page of iterateFilterPages(buildSolicitacaoFilterQuery(supabase, filters))) {
    rows.push(...filterPage(page, filters));
  }
  return rows;
}

export async function listSolicitacaoStatuses(supabase: Supabase) {
  const statuses = new Set<string>();
  const query = buildSolicitacaoFilterQuery(supabase, {}, 'solic_status');
  for await (const page of iterateFilterPages(query)) {
    for (const row of page) statuses.add(getSolicitacaoStatusKey(row.solic_status));
  }
  return [...statuses].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export async function* iterateSolicitacoesForExport(supabase: Supabase, input: ExportInput, signal?: AbortSignal) {
  const { scope, campoData, dataInicial, dataFinal, ...screenFilters } = input;
  const { searchTerm, ...filters } = scope === 'all' ? { sortBy: input.sortBy } : screenFilters;
  let query = buildSolicitacaoFilterQuery(supabase, filters, exportColumns);
  if ((scope === 'period' || scope === undefined) && (dataInicial || dataFinal)) {
    const dateField = campoData ?? getDateFieldFromSortBy(filters.sortBy);
    if (dataInicial) query = query.gte(dateField, dataInicial);
    query = query.lt(dateField, nextCalendarDay(dataFinal ?? getSolicitacaoCalendarDate()));
  }
  if (signal) query = query.abortSignal(signal);

  for await (const page of iterateFilterPages(query, signal)) {
    const rows = filterPage(page, filters);
    const matches = searchTerm
      ? new Set(new Fuse(rows, solicitacaoSearchOptions).search(searchTerm).map(result => result.refIndex))
      : undefined;

    for (const [index, row] of rows.entries()) {
      if (signal?.aborted) return;
      if (!matches || matches.has(index)) yield row;
    }
  }
}

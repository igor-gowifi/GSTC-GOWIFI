import { sql } from './postgres';
import { getDateFieldFromSortBy, getSolicitacaoCalendarDate } from '../../shared/solicitacaoFilters';
import type { FilterInput, ExportInput } from '../solicitacaoQueries';
import type { Solicitacao } from '../filterCoordinator';

const sortColumns = new Map([
  ['data-criacao', 'solic_data_criacao'],
  ['data-atividade', 'solic_data_atividade'],
  ['data-conclusao', 'solic_data_conclusao'],
  ['status', 'solic_status'],
  ['projeto', 'solic_projeto'],
  ['operadora', 'solic_operadora'],
  ['ticket', 'solic_freshdesk'],
]);

const exportColumns = [
  'id', 'solic_nome', 'solic_projeto', 'solic_servico', 'solic_operadora', 'solic_freshdesk',
  'solic_contato_local', 'solic_rua', 'solic_numero', 'solic_complemento', 'solic_bairro',
  'solic_cidade', 'solic_uf', 'solic_cep', 'solic_latitude', 'solic_longitude',
  'solic_data_criacao', 'solic_data_atividade', 'solic_hora_atividade', 'solic_data_conclusao',
  'solic_horario_chegada', 'solic_horario_liberacao', 'solic_horario_termino', 'solic_status',
  'solic_faturamento', 'solic_tecnico_nome', 'solic_tecnico_cpf', 'solic_tecnico_telefone',
  'solic_empresa_parceira', 'solic_observacoes',
];

function buildSolicitacaoFilterQuery(input: FilterInput, columns?: string[], period?: ExportInput) {
  const conditions = [sql`s.solic_ativo`];
  if (input.assigneeId) conditions.push(sql`AND s.solic_atribuido_a = ${input.assigneeId}`);
  if (input.schedulerId) conditions.push(sql`AND s.solic_agendamento_responsavel_id = ${input.schedulerId}`);
  if (input.projeto) conditions.push(sql`AND s.solic_projeto ILIKE ${input.projeto}`);
  if (input.servico) conditions.push(sql`AND s.solic_servico ILIKE ${input.servico}`);
  if (input.cidade) conditions.push(sql`AND s.solic_cidade = ${input.cidade}`);
  if (input.uf) conditions.push(sql`AND s.solic_uf = ${input.uf}`);
  if (input.dataAtividadeStart) conditions.push(sql`AND s.solic_data_atividade >= ${input.dataAtividadeStart}`);
  if (input.dataAtividadeEnd) conditions.push(sql`AND s.solic_data_atividade <= ${input.dataAtividadeEnd}`);
  if (input.dataCriacaoStart) conditions.push(sql`AND s.solic_data_criacao >= ${input.dataCriacaoStart}`);
  if (input.dataCriacaoEnd) conditions.push(sql`AND s.solic_data_criacao <= ${input.dataCriacaoEnd}`);
  if (input.dataConclusaoStart) conditions.push(sql`AND s.solic_data_conclusao >= ${input.dataConclusaoStart}`);
  if (input.dataConclusaoEnd) conditions.push(sql`AND s.solic_data_conclusao <= ${input.dataConclusaoEnd}`);

  if (period && (period.scope === 'period' || period.scope === undefined) && (period.dataInicial || period.dataFinal)) {
    const dateField = period.campoData ?? getDateFieldFromSortBy(input.sortBy);
    if (period.dataInicial) conditions.push(sql`AND s.${sql(dateField)} >= ${period.dataInicial}`);
    conditions.push(sql`AND s.${sql(dateField)} < ${nextCalendarDay(period.dataFinal ?? getSolicitacaoCalendarDate())}`);
  }

  const sort = /^(.*)-(asc|desc)$/.exec(input.sortBy ?? '');
  const column = sort && sortColumns.get(sort[1]);
  const direction = column && sort?.[2] === 'asc' ? sql`ASC` : sql`DESC`;
  const select = columns ? sql(columns.map(name => 's.' + name)) : sql`s.*`;
  const company = input.empresaParceira
    ? sql`, CASE WHEN t.id IS NOT NULL THEN json_build_object('tec_empresa_parceira', t.tec_empresa_parceira) END AS tecnicos`
    : sql``;
  const join = input.empresaParceira ? sql`LEFT JOIN public.tecnicos t ON t.id = s.solic_tecnico_id` : sql``;
  return sql`
    SELECT ${select} ${company} FROM public.solicitacoes s ${join}
    WHERE ${conditions}
    ORDER BY s.${sql(column || 'solic_data_criacao')} ${direction}, s.id ${direction}
  `;
}

function nextCalendarDay(date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export async function readPage(filters: FilterInput, mode: 'list' | 'status' | 'export', offset: number, period?: ExportInput) {
  const columns = mode === 'export' ? exportColumns : mode === 'status' ? ['solic_status'] : undefined;
  const query = buildSolicitacaoFilterQuery(filters, columns, period);
  return await sql<Solicitacao[]>`${query} LIMIT 1000 OFFSET ${offset}`;
}

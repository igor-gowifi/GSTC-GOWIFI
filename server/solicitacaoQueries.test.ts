import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSolicitacaoCalendarDate, getSolicitacaoStatusLabel } from '../shared/solicitacaoFilters';
import type { createSupabaseServerClient } from './supabaseUsers';
import {
  assertSolicitacaoFilterAccess, iterateSolicitacoesForExport, listSolicitacoesByFilters,
  listSolicitacaoStatuses, solicitacaoExportInput,
} from './solicitacaoQueries';

type QueryRow = {
  id: number;
  solic_nome?: string;
  solic_status?: string | null;
  solic_data_atividade?: string | null;
  solic_empresa_parceira?: string | null;
  tecnicos?: { tec_empresa_parceira: string };
};

function queryForRows(rows: QueryRow[] = []) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    ilike: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    range: vi.fn(async (start: number, end: number) => ({ data: rows.slice(start, end + 1), error: null })),
  };
  const supabase = { from: vi.fn().mockReturnValue(query) } as unknown as ReturnType<typeof createSupabaseServerClient>;
  return { query, supabase };
}

async function collect<T>(iterator: AsyncIterable<T>) {
  const rows: T[] = [];
  for await (const row of iterator) rows.push(row);
  return rows;
}

describe('Consulta da exportação de solicitações', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T02:59:59Z'));
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    [{}, true],
    [{ dataInicial: '2026-11-16', dataFinal: '2026-12-16' }, true],
    [{ dataInicial: '2026-12-16', dataFinal: '2026-12-16' }, true],
    [{ dataInicial: '2026-12-17', dataFinal: '2026-12-16' }, false],
    [{ dataInicial: '2026-02-29', dataFinal: '2026-03-01' }, false],
    [{ scope: 'period' }, false],
    [{ scope: 'all' }, true],
    [{ scope: 'period', dataInicial: '2026-12-01', campoData: 'id' }, false],
  ])('valida o período %j', (input, valid) => {
    expect(solicitacaoExportInput.safeParse(input).success).toBe(valid);
  });

  it('bloqueia o futuro nas duas datas e aceita hoje no calendário de São Paulo', () => {
    expect(getSolicitacaoCalendarDate()).toBe('2026-12-31');
    for (const field of ['dataInicial', 'dataFinal']) {
      expect(solicitacaoExportInput.safeParse({ scope: 'period', [field]: '2026-12-31' }).success).toBe(true);
      expect(solicitacaoExportInput.safeParse({ scope: 'period', [field]: '2027-01-01' }).success).toBe(false);
    }
    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
    expect(getSolicitacaoCalendarDate()).toBe('2027-01-01');
    expect(solicitacaoExportInput.safeParse({ scope: 'period', dataFinal: '2027-01-01' }).success).toBe(true);
  });

  it('inclui o dia atual e exclui o futuro quando o período tem apenas data inicial', async () => {
    const { query, supabase } = queryForRows();
    const input = solicitacaoExportInput.parse({
      scope: 'period', campoData: 'solic_data_atividade', dataInicial: '2026-12-30',
    });
    await collect(iterateSolicitacoesForExport(supabase, input));
    expect(query.gte.mock.calls).toEqual([['solic_data_atividade', '2026-12-30']]);
    expect(query.lt.mock.calls).toEqual([['solic_data_atividade', '2027-01-01']]);
  });

  it.each([
    ['data-atividade-asc', undefined, 'solic_data_atividade'],
    ['data-conclusao-desc', undefined, 'solic_data_conclusao'],
    ['status-asc', undefined, 'solic_data_criacao'],
    ['data-criacao-desc', 'solic_data_atividade', 'solic_data_atividade'],
    ['data-atividade-asc', 'solic_data_conclusao', 'solic_data_conclusao'],
  ])('usa a data escolhida no modal ou a data da tela para %s, campo %s', async (sortBy, campoData, expected) => {
    const { query, supabase } = queryForRows();
    const input = solicitacaoExportInput.parse({
      scope: 'period', sortBy, campoData, dataInicial: '2026-12-29', dataFinal: '2026-12-31',
    });
    await collect(iterateSolicitacoesForExport(supabase, input));
    expect(query.gte.mock.calls).toEqual([[expected, '2026-12-29']]);
    expect(query.lt.mock.calls).toEqual([[expected, '2027-01-01']]);
  });

  it('exporta tudo mesmo com critérios anteriores, mantendo apenas as solicitações ativas', async () => {
    const { query, supabase } = queryForRows([{ id: 1 }]);
    const input = solicitacaoExportInput.parse({
      scope: 'all', status: 'pendente', mes: '1', ano: '2000', cidade: 'São Paulo',
      searchTerm: 'Vistoria', assigneeId: '202af4e5-3811-4e64-b74b-9b18d68da4f9',
      dataInicial: '2026-12-10', dataFinal: '2026-12-16',
    });
    await expect(collect(iterateSolicitacoesForExport(supabase, input))).resolves.toEqual([{ id: 1 }]);
    expect(query.eq.mock.calls).toEqual([['solic_ativo', true]]);
    expect(query.ilike).not.toHaveBeenCalled();
    expect(query.gte).not.toHaveBeenCalled();
    expect(query.lt).not.toHaveBeenCalled();
  });

  it('permite usar apenas os filtros da tela', async () => {
    const agendado = { id: 1, solic_status: 'Agendado' };
    const { query, supabase } = queryForRows([agendado, { id: 2, solic_status: 'Pendente' }]);
    await expect(collect(iterateSolicitacoesForExport(supabase, { scope: 'filtered', status: 'agendado' })))
      .resolves.toEqual([agendado]);
    expect(query.gte).not.toHaveBeenCalled();
    expect(query.lt).not.toHaveBeenCalled();
  });

  it('lista e exporta as OS atrasadas com a virada do dia no fuso de São Paulo', async () => {
    const { supabase } = queryForRows([
      { id: 1, solic_status: 'Agendado', solic_data_atividade: '2026-12-30' },
      { id: 2, solic_status: 'atribuidas', solic_data_atividade: '2026-12-31T00:00:00Z' },
      { id: 3, solic_status: 'Agendado', solic_data_atividade: '2027-01-01' },
      { id: 4, solic_status: 'Concluído', solic_data_atividade: '2026-12-30' },
      { id: 5, solic_status: 'Cancelado', solic_data_atividade: '2026-12-30' },
      { id: 6, solic_status: 'Pendente', solic_data_atividade: '2026-12-30' },
      { id: 7, solic_status: 'Agendado', solic_data_atividade: null },
      { id: 8, solic_status: 'Atrasado' },
    ]);
    const filters = { status: 'Atrasado' };
    const listedBeforeMidnight = await listSolicitacoesByFilters(supabase, filters);
    expect(listedBeforeMidnight.map(row => row.id)).toEqual([1, 8]);

    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
    const listed = await listSolicitacoesByFilters(supabase, filters);
    expect(listed.map(row => row.id)).toEqual([1, 2, 8]);
    await expect(collect(iterateSolicitacoesForExport(supabase, { ...filters, scope: 'filtered' })))
      .resolves.toEqual(listed);
  });

  it('combina os filtros da tela com o período de um dia em uma única consulta', async () => {
    const { query, supabase } = queryForRows();
    const assigneeId = '202af4e5-3811-4e64-b74b-9b18d68da4f9';
    const schedulerId = '7d793dd0-24e1-43f4-8453-e70186c7a0d2';
    const filters = solicitacaoExportInput.parse({
      status: 'pendente', projeto: 'Instalação', servico: 'Vistoria', cidade: 'São Paulo', uf: 'SP',
      empresaParceira: 'Parceira', assigneeId, schedulerId, dataInicial: '2026-12-16', dataFinal: '2026-12-16',
      dataAtividadeStart: '2026-12-02',
    });

    expect(() => assertSolicitacaoFilterAccess(filters, 'admin')).toThrow();
    expect(() => assertSolicitacaoFilterAccess(filters, 'analista')).toThrow();
    expect(() => assertSolicitacaoFilterAccess(filters, 'adminmaster')).not.toThrow();
    await expect(collect(iterateSolicitacoesForExport(supabase, filters))).resolves.toEqual([]);

    expect(query.select).toHaveBeenCalledWith(expect.stringContaining('tecnicos:solic_tecnico_id(tec_empresa_parceira)'));
    expect(query.eq.mock.calls).toEqual([
      ['solic_ativo', true], ['solic_atribuido_a', assigneeId], ['solic_agendamento_responsavel_id', schedulerId],
      ['solic_cidade', 'São Paulo'], ['solic_uf', 'SP'],
    ]);
    expect(query.ilike.mock.calls).toEqual([
      ['solic_projeto', 'Instalação'], ['solic_servico', 'Vistoria'],
    ]);
    expect(query.gte.mock.calls).toEqual([
      ['solic_data_atividade', '2026-12-02'], ['solic_data_criacao', '2026-12-16'],
    ]);
    expect(query.lt).toHaveBeenCalledWith('solic_data_criacao', '2026-12-17');
  });

  it('inclui no menu os status de todos os lotes e reúne grafias equivalentes', async () => {
    const pendentes = Array.from({ length: 1000 }, (_, id) => ({ id, solic_status: 'Pendente' }));
    const { supabase, query } = queryForRows([
      ...pendentes,
      { id: 1000, solic_status: 'AGUARDANDO CLARO' },
      { id: 1001, solic_status: ' aguardando_claro ' },
      { id: 1002, solic_status: 'Cancelada' },
      { id: 1003, solic_status: 'Em revisão' },
      { id: 1004, solic_status: null },
      { id: 1005, solic_status: 'Cancelado' },
      { id: 1006, solic_status: 'Em Progresso' },
      { id: 1007, solic_status: 'em_programacao' },
    ]);
    const statuses = await listSolicitacaoStatuses(supabase);
    expect(statuses.map(getSolicitacaoStatusLabel)).toEqual([
      'Aguardando Claro', 'Cancelada', 'Desconhecido', 'Em programação', 'Em revisão', 'Pendente',
    ]);
    expect(query.eq).toHaveBeenCalledWith('solic_ativo', true);

    const filters = { status: 'aguardando claro' };
    const listed = await listSolicitacoesByFilters(supabase, filters);
    const exported = await collect(iterateSolicitacoesForExport(supabase, { ...filters, scope: 'filtered' }));
    expect(listed.map(row => row.id)).toEqual([1000, 1001]);
    expect(exported).toEqual(listed);
    const canceled = await listSolicitacoesByFilters(supabase, { status: 'Cancelada' });
    expect(canceled.map(row => row.id)).toEqual([1002, 1005]);
  });

  it('usa a empresa da solicitação ou, na ausência dela, a do técnico em todos os lotes', async () => {
    const records = Array.from({ length: 1000 }, (_, id) => ({
      id, solic_empresa_parceira: 'Outra', tecnicos: { tec_empresa_parceira: 'Parceira' },
    }));
    const { supabase } = queryForRows([
      ...records,
      { id: 1000, solic_empresa_parceira: 'Parceira', tecnicos: { tec_empresa_parceira: 'Outra' } },
      { id: 1001, solic_empresa_parceira: null, tecnicos: { tec_empresa_parceira: 'Parceira' } },
      { id: 1002, solic_empresa_parceira: 'Parceira' },
    ]);
    const filters = { empresaParceira: 'Parceira' };
    const listed = await listSolicitacoesByFilters(supabase, filters);
    const exported = await collect(iterateSolicitacoesForExport(supabase, { ...filters, scope: 'filtered' }));
    expect(listed.map(row => row.id)).toEqual([1000, 1001, 1002]);
    expect(exported).toEqual(listed);
    expect(exported.map(row => row.solic_empresa_parceira)).toEqual(['Parceira', 'Parceira', 'Parceira']);
  });

  it('percorre todos os lotes mesmo sem filtros', async () => {
    const rows = Array.from({ length: 2501 }, (_, id) => ({ id }));
    const { query, supabase } = queryForRows(rows);
    const exported = await collect(iterateSolicitacoesForExport(supabase, {}));

    expect(exported).toEqual(rows);
    expect(query.range.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999], [2501, 3500]]);
    expect(query.eq.mock.calls).toEqual([['solic_ativo', true]]);
    expect(query.gte).not.toHaveBeenCalled();
    expect(query.lt).not.toHaveBeenCalled();
  });

  it('aplica a busca aproximada e não consulta novos lotes após cancelamento', async () => {
    const { query, supabase } = queryForRows([
      { id: 1, solic_nome: 'Instalação de rede' },
      { id: 2, solic_nome: 'Vistoria técnica' },
    ]);
    const controller = new AbortController();
    const iterator = iterateSolicitacoesForExport(supabase, { searchTerm: 'Instalacão' }, controller.signal);

    await expect(iterator.next()).resolves.toEqual({ done: false, value: { id: 1, solic_nome: 'Instalação de rede' } });
    controller.abort();
    await expect(iterator.next()).resolves.toMatchObject({ done: true });
    expect(query.abortSignal).toHaveBeenCalledWith(controller.signal);
    expect(query.range).toHaveBeenCalledTimes(1);
  });
});

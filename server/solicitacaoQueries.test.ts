import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSolicitacaoCalendarDate, getSolicitacaoStatusLabel } from '../shared/solicitacaoFilters';
import { page, queryForRows } from './test/solicitacaoPages';
vi.mock('./dataClient', async () => ({ callData: async (_name: string, args: any[]) => (await import('./data/pages')).readPage(...args) }));
vi.mock('./data/postgres', async () => ({ sql: (await import('./test/solicitacaoPages')).sql }));
import {
  assertSolicitacaoFilterAccess, iterateSolicitacoesForExport, listSolicitacoesByFilters,
  listSolicitacaoStatuses, solicitacaoExportInput,
} from './solicitacaoQueries';

async function collect<T>(iterator: AsyncIterable<T>) {
  const rows: T[] = [];
  for await (const row of iterator) rows.push(row);
  return rows;
}

describe('Consulta da exportação de solicitações', () => {
  beforeEach(() => {
    page.mockReset();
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
    queryForRows();
    const input = solicitacaoExportInput.parse({
      scope: 'period', campoData: 'solic_data_atividade', dataInicial: '2026-12-30',
    });
    await collect(iterateSolicitacoesForExport(input));
    expect(page).toHaveBeenCalledWith(expect.stringContaining('s."solic_data_atividade" >= 2026-12-30'), 1000, 0);
    expect(page).toHaveBeenCalledWith(expect.stringContaining('s."solic_data_atividade" < 2027-01-01'), 1000, 0);
  });

  it.each([
    ['data-atividade-asc', undefined, 'solic_data_atividade'],
    ['data-conclusao-desc', undefined, 'solic_data_conclusao'],
    ['status-asc', undefined, 'solic_data_criacao'],
    ['data-criacao-desc', 'solic_data_atividade', 'solic_data_atividade'],
    ['data-atividade-asc', 'solic_data_conclusao', 'solic_data_conclusao'],
  ])('usa a data escolhida no modal ou a data da tela para %s, campo %s', async (sortBy, campoData, expected) => {
    queryForRows();
    const input = solicitacaoExportInput.parse({
      scope: 'period', sortBy, campoData, dataInicial: '2026-12-29', dataFinal: '2026-12-31',
    });
    await collect(iterateSolicitacoesForExport(input));
    expect(page.mock.calls[0][0]).toContain('s."' + expected + '" >= 2026-12-29');
    expect(page.mock.calls[0][0]).toContain('s."' + expected + '" < 2027-01-01');
  });

  it('exporta tudo mesmo com critérios anteriores, mantendo apenas as solicitações ativas', async () => {
    queryForRows([{ id: 1 }]);
    const input = solicitacaoExportInput.parse({
      scope: 'all', status: 'pendente', mes: '1', ano: '2000', cidade: 'São Paulo',
      searchTerm: 'Vistoria', assigneeId: '202af4e5-3811-4e64-b74b-9b18d68da4f9',
      dataInicial: '2026-12-10', dataFinal: '2026-12-16',
    });
    await expect(collect(iterateSolicitacoesForExport(input))).resolves.toEqual([{ id: 1 }]);
    expect(page.mock.calls[0][0]).toContain('WHERE s.solic_ativo');
    expect(page.mock.calls[0][0]).not.toContain('ILIKE');
    expect(page.mock.calls[0][0]).not.toMatch(/ >= | < /);
  });

  it('permite usar apenas os filtros da tela', async () => {
    const agendado = { id: 1, solic_status: 'Agendado' };
    queryForRows([agendado, { id: 2, solic_status: 'Pendente' }]);
    await expect(collect(iterateSolicitacoesForExport({ scope: 'filtered', status: 'agendado' })))
      .resolves.toEqual([agendado]);
    expect(page.mock.calls[0][0]).not.toMatch(/ >= | < /);
  });

  it('lista e exporta as OS atrasadas com a virada do dia no fuso de São Paulo', async () => {
    queryForRows([
      { id: 1, solic_status: 'Agendado', solic_data_atividade: '2026-12-30' },
      { id: 2, solic_status: 'atribuidas', solic_data_atividade: '2026-12-31T00:00:00Z' },
      { id: 3, solic_status: 'Agendado', solic_data_atividade: '2027-01-01' },
      { id: 4, solic_status: 'Concluído', solic_data_atividade: '2026-12-30' },
      { id: 5, solic_status: 'Cancelado', solic_data_atividade: '2026-12-30' },
      { id: 6, solic_status: 'Pendente', solic_data_atividade: '2026-12-30' },
      { id: 7, solic_status: 'Agendado', solic_data_atividade: null },
      { id: 8, solic_status: 'Atrasado' },
      { id: 9, solic_status: 'Pendente', solic_data_atividade: '2026-12-31' },
      { id: 10, solic_status: 'Pendente', solic_data_atividade: null },
      { id: 11, solic_status: 'Pendente', solic_data_atividade: '2027-01-02' },
    ]);
    const filters = { status: 'Atrasado' };
    const listedBeforeMidnight = await listSolicitacoesByFilters(filters);
    expect(listedBeforeMidnight.map(row => row.id)).toEqual([1, 6, 8]);

    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'));
    const listed = await listSolicitacoesByFilters(filters);
    expect(listed.map(row => row.id)).toEqual([1, 2, 6, 8, 9]);
    const pendentes = await listSolicitacoesByFilters({ status: 'Pendente' });
    const agendadas = await listSolicitacoesByFilters({ status: 'Agendado' });
    expect(pendentes.map(row => row.id)).toEqual([10, 11]);
    expect(agendadas.map(row => row.id)).toEqual([3, 7]);
    await expect(collect(iterateSolicitacoesForExport({ ...filters, scope: 'filtered' })))
      .resolves.toEqual(listed);
  });

  it('combina semana, mês e ano pela data selecionada no calendário de São Paulo', async () => {
    vi.setSystemTime(new Date('2027-02-01T02:59:59Z'));
    queryForRows([
      { id: 1, solic_data_criacao: '2027-01-25', solic_data_atividade: '2027-02-01' },
      { id: 2, solic_data_criacao: '2027-01-24', solic_data_atividade: '2027-01-31' },
    ]);
    const filters = { semana: 'esta-semana', mes: '1', ano: '2027' } as const;
    const criacao = await listSolicitacoesByFilters({ ...filters, sortBy: 'data-criacao' });
    const atividade = await listSolicitacoesByFilters({ ...filters, sortBy: 'data-atividade' });
    expect(criacao.map(row => row.id)).toEqual([1]);
    expect(atividade.map(row => row.id)).toEqual([2]);
  });

  it('combina os filtros da tela com o período de um dia em uma única consulta', async () => {
    queryForRows();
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
    await expect(collect(iterateSolicitacoesForExport(filters))).resolves.toEqual([]);

    const statement = page.mock.calls[0][0];
    for (const condition of [
      'LEFT JOIN public.tecnicos', 's.solic_ativo', 's.solic_atribuido_a = ' + assigneeId,
      's.solic_agendamento_responsavel_id = ' + schedulerId, 's.solic_cidade = São Paulo',
      's.solic_uf = SP', 's.solic_projeto ILIKE Instalação', 's.solic_servico ILIKE Vistoria',
      's.solic_data_atividade >= 2026-12-02', 's."solic_data_criacao" >= 2026-12-16',
      's."solic_data_criacao" < 2026-12-17',
    ]) expect(statement).toContain(condition);
  });

  it('inclui no menu os status de todos os lotes e reúne grafias equivalentes', async () => {
    const pendentes = Array.from({ length: 1000 }, (_, id) => ({ id, solic_status: 'Pendente' }));
    queryForRows([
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
    const statuses = await listSolicitacaoStatuses();
    expect(statuses.map(getSolicitacaoStatusLabel)).toEqual([
      'Aguardando Claro', 'Cancelada', 'Desconhecido', 'Em programação', 'Em revisão', 'Pendente',
    ]);
    expect(page.mock.calls[0][0]).toContain('WHERE s.solic_ativo');

    const filters = { status: 'aguardando claro' };
    const listed = await listSolicitacoesByFilters(filters);
    const exported = await collect(iterateSolicitacoesForExport({ ...filters, scope: 'filtered' }));
    expect(listed.map(row => row.id)).toEqual([1000, 1001]);
    expect(exported).toEqual(listed);
    const canceled = await listSolicitacoesByFilters({ status: 'Cancelada' });
    expect(canceled.map(row => row.id)).toEqual([1002, 1005]);
  });

  it('usa a empresa da solicitação ou, na ausência dela, a do técnico em todos os lotes', async () => {
    const records = Array.from({ length: 1000 }, (_, id) => ({
      id, solic_empresa_parceira: 'Outra', tecnicos: { tec_empresa_parceira: 'Parceira' },
    }));
    queryForRows([
      ...records,
      { id: 1000, solic_empresa_parceira: 'Parceira', tecnicos: { tec_empresa_parceira: 'Outra' } },
      { id: 1001, solic_empresa_parceira: null, tecnicos: { tec_empresa_parceira: 'Parceira' } },
      { id: 1002, solic_empresa_parceira: 'Parceira' },
    ]);
    const filters = { empresaParceira: 'Parceira' };
    const listed = await listSolicitacoesByFilters(filters);
    const exported = await collect(iterateSolicitacoesForExport({ ...filters, scope: 'filtered' }));
    expect(listed.map(row => row.id)).toEqual([1000, 1001, 1002]);
    expect(exported.map(row => row.id)).toEqual(listed.map(row => row.id));
    expect(exported.map(row => row.solic_empresa_parceira)).toEqual(['Parceira', 'Parceira', 'Parceira']);
  });

  it('percorre todos os lotes mesmo sem filtros', async () => {
    const rows = Array.from({ length: 2501 }, (_, id) => ({ id }));
    queryForRows(rows);
    const exported = await collect(iterateSolicitacoesForExport({}));

    expect(exported).toEqual(rows);
    expect(page.mock.calls.map(([, limit, offset]) => [limit, offset])).toEqual([[1000, 0], [1000, 1000], [1000, 2000], [1000, 2501]]);
    expect(page.mock.calls[0][0]).toContain('WHERE s.solic_ativo');
    expect(page.mock.calls[0][0]).not.toMatch(/ >= | < /);
  });

  it('aplica a busca aproximada e não consulta novos lotes após cancelamento', async () => {
    queryForRows([
      { id: 1, solic_nome: 'Instalação de rede' },
      { id: 2, solic_nome: 'Vistoria técnica' },
    ]);
    const controller = new AbortController();
    const iterator = iterateSolicitacoesForExport({ searchTerm: 'Instalacão' }, controller.signal);

    await expect(iterator.next()).resolves.toEqual({ done: false, value: { id: 1, solic_nome: 'Instalação de rede' } });
    controller.abort();
    await expect(iterator.next()).resolves.toMatchObject({ done: true });
    expect(page).toHaveBeenCalledTimes(1);
  });
});

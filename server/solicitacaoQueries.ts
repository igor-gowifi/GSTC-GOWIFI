import { TRPCError } from '@trpc/server';
import Fuse from 'fuse.js';
import { z } from 'zod';
import {
  canFilterByAssignee, canFilterByScheduler, getSolicitacaoCalendarDate, getSolicitacaoStatusKey,
  solicitacaoDateFields, solicitacaoSearchOptions,
} from '../shared/solicitacaoFilters';
import { applyCoordinatedFilters, type Solicitacao } from './filterCoordinator';
import { callData } from './dataClient';
import type { SolicitacaoExportRow } from '../shared/solicitacaoExport';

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

export type FilterInput = z.infer<typeof solicitacaoFilterInput>;
export type ExportInput = z.infer<typeof solicitacaoExportInput>;

export function assertSolicitacaoFilterAccess(input: FilterInput, role: string | undefined) {
  if ((input.assigneeId && !canFilterByAssignee(role)) || (input.schedulerId && !canFilterByScheduler(role))) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Este filtro não está disponível para o seu perfil.' });
  }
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

async function* iterateFilterPages(filters: FilterInput, mode: 'list' | 'status' | 'export', period?: ExportInput, signal?: AbortSignal) {
  let offset = 0;
  while (!signal?.aborted) {
    const data = await callData('readPage', [filters, mode, offset, period], signal);
    if (signal?.aborted || !data.length) return;
    yield data;
    offset += data.length;
  }
}

export async function listSolicitacoesByFilters(filters: FilterInput) {
  const rows: Solicitacao[] = [];
  for await (const page of iterateFilterPages(filters, 'list')) {
    rows.push(...filterPage(page, filters));
  }
  return rows;
}

export async function listSolicitacaoStatuses() {
  const statuses = new Set<string>();
  for await (const page of iterateFilterPages({}, 'status')) {
    for (const row of page) statuses.add(getSolicitacaoStatusKey(row.solic_status));
  }
  return [...statuses].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export async function* iterateSolicitacoesForExport(input: ExportInput, signal?: AbortSignal) {
  const { searchTerm, ...filters } = input.scope === 'all' ? { sortBy: input.sortBy } : input;

  for await (const page of iterateFilterPages(filters, 'export', input, signal)) {
    const rows = filterPage(page, filters);
    const matches = searchTerm
      ? new Set(new Fuse(rows, solicitacaoSearchOptions).search(searchTerm).map(result => result.refIndex))
      : undefined;

    for (const [index, row] of rows.entries()) {
      if (signal?.aborted) return;
      if (!matches || matches.has(index)) {
        const { tecnicos, ...record } = row;
        yield record satisfies SolicitacaoExportRow;
      }
    }
  }
}

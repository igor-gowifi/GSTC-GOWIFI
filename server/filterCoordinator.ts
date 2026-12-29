/**
 * Filter Coordinator
 * Ensures all filters work together in harmony (AND logic)
 * Each filter is applied in sequence, narrowing down results
 */

import { isDateInDay, isDateInMonth, isDateInYear } from './filterHelper';
import { getWeekRange, isDateInWeekRange } from './weekHelper';
import { getDateFieldFromSortBy } from './filterHelper';
import {
  getSolicitacaoCalendarDate, getSolicitacaoDisplayStatusKey, getSolicitacaoStatusKey,
} from '../shared/solicitacaoFilters';

export interface FilterInput {
  searchTerm?: string;
  status?: string;
  projeto?: string;
  empresaParceira?: string;
  dia?: 'hoje' | 'ontem' | 'amanha' | '';
  semana?: 'esta-semana' | 'semana-passada' | 'semana-que-vem' | '1a-semana' | '2a-semana' | '3a-semana' | '4a-semana' | '';
  mes?: string;
  ano?: string;
  sortBy?: string;
  dataCriacaoStart?: string;
  dataCriacaoEnd?: string;
  dataAtividadeStart?: string;
  dataAtividadeEnd?: string;
  dataConclusaoStart?: string;
  dataConclusaoEnd?: string;
}

export interface Solicitacao {
  id: string | number;
  solic_criado_por?: string | null;
  solic_criado_por_nome?: string | null;
  solic_atribuido_a?: string | null;
  solic_atribuido_a_nome?: string | null;
  solic_agendamento_responsavel_id?: string | null;
  solic_agendamento_responsavel_nome?: string | null;
  solic_nome?: string;
  solic_projeto?: string;
  solic_servico?: string;
  solic_status?: string | null;
  solic_contato_local?: string;
  solic_observacoes?: string;
  solic_freshdesk?: string;
  solic_data_criacao?: string;
  solic_data_atividade?: string;
  solic_data_conclusao?: string;
  solic_tecnico_id?: string;
  solic_empresa_parceira?: string | null;
  tecnicos?: { tec_empresa_parceira?: string | null } | null;
  [key: string]: any;
}

/**
 * Apply all filters in a coordinated way
 * Filters are applied in order, each narrowing down the results
 */
export function applyCoordinatedFilters(
  data: Solicitacao[],
  input: FilterInput
): Solicitacao[] {
  let filtered = [...data];

  console.log(`[FilterCoordinator] Starting with ${filtered.length} solicitacoes`);

  // 1. Apply search term filter (text-based)
  if (input.searchTerm) {
    filtered = applySearchFilter(filtered, input.searchTerm);
    console.log(`[FilterCoordinator] After search: ${filtered.length} solicitacoes`);
  }

  // 2. Apply status filter
  if (input.status) {
    filtered = applyStatusFilter(filtered, input.status);
    console.log(`[FilterCoordinator] After status filter: ${filtered.length} solicitacoes`);
  }

  // 3. Apply projeto filter
  if (input.projeto) {
    filtered = applyProjetoFilter(filtered, input.projeto);
    console.log(`[FilterCoordinator] After projeto filter: ${filtered.length} solicitacoes`);
  }

  // 4. Apply date filters (day, week, month, year)
  // These all work together based on sortBy
  if (input.dia || input.semana || input.mes || input.ano) {
    filtered = applyDateFilters(filtered, input);
    console.log(`[FilterCoordinator] After date filters: ${filtered.length} solicitacoes`);
  }

  // 5. Apply date range filters (if provided)
  if (input.dataCriacaoStart || input.dataCriacaoEnd) {
    filtered = applyDateRangeFilter(filtered, 'solic_data_criacao', input.dataCriacaoStart, input.dataCriacaoEnd);
    console.log(`[FilterCoordinator] After creation date range: ${filtered.length} solicitacoes`);
  }

  if (input.dataAtividadeStart || input.dataAtividadeEnd) {
    filtered = applyDateRangeFilter(filtered, 'solic_data_atividade', input.dataAtividadeStart, input.dataAtividadeEnd);
    console.log(`[FilterCoordinator] After activity date range: ${filtered.length} solicitacoes`);
  }

  if (input.dataConclusaoStart || input.dataConclusaoEnd) {
    filtered = applyDateRangeFilter(filtered, 'solic_data_conclusao', input.dataConclusaoStart, input.dataConclusaoEnd);
    console.log(`[FilterCoordinator] After conclusion date range: ${filtered.length} solicitacoes`);
  }

  console.log(`[FilterCoordinator] Final result: ${filtered.length} solicitacoes`);
  return filtered;
}

/**
 * Apply search term filter
 */
function applySearchFilter(data: Solicitacao[], searchTerm: string): Solicitacao[] {
  const term = searchTerm.toLowerCase();
  return data.filter(sol => {
    const searchFields = [
      sol.solic_nome,
      sol.solic_projeto,
      sol.solic_servico,
      sol.solic_contato_local,
      sol.solic_observacoes,
      sol.solic_freshdesk
    ].map(f => (f || '').toString().toLowerCase());
    return searchFields.some(field => field.includes(term));
  });
}

/**
 * Apply status filter
 */
function applyStatusFilter(data: Solicitacao[], status: string): Solicitacao[] {
  const key = getSolicitacaoStatusKey(status);
  const today = getSolicitacaoCalendarDate();
  return data.filter(sol => getSolicitacaoDisplayStatusKey(sol.solic_status, sol.solic_data_atividade, today) === key);
}

/**
 * Apply projeto filter
 */
function applyProjetoFilter(data: Solicitacao[], projeto: string): Solicitacao[] {
  return data.filter(sol => {
    const solProjeto = (sol.solic_projeto || '').toLowerCase();
    return solProjeto.includes(projeto.toLowerCase());
  });
}

/**
 * Apply date filters (day, week, month, year)
 * All work together based on sortBy
 */
function applyDateFilters(data: Solicitacao[], input: FilterInput): Solicitacao[] {
  const dateField = getDateFieldFromSortBy(input.sortBy || undefined);
  const month = input.mes ? Number(input.mes) : undefined;
  const year = input.ano ? Number(input.ano) : Number(getSolicitacaoCalendarDate().slice(0, 4));
  const weekRange = input.semana ? getWeekRange(input.semana, month, year) : undefined;

  return data.filter(sol => {
    const dateValue = sol[dateField];
    if (!dateValue) return false;

    const date = new Date(`${dateValue.slice(0, 10)}T00:00:00`);
    if (input.dia && !isDateInDay(date, input.dia)) return false;
    if (weekRange && !isDateInWeekRange(date, weekRange)) return false;
    if (month && !isDateInMonth(date, month, year)) return false;
    if (input.ano && !isDateInYear(date, year)) return false;
    return true;
  });
}

/**
 * Apply date range filter
 */
function applyDateRangeFilter(
  data: Solicitacao[],
  dateField: string,
  startDate?: string,
  endDate?: string
): Solicitacao[] {
  if (!startDate && !endDate) {
    return data;
  }

  return data.filter(sol => {
    const dateValue = sol[dateField as keyof typeof sol];
    if (!dateValue) return false;

    const date = new Date(dateValue as string).getTime();
    const start = startDate ? new Date(startDate).getTime() : -Infinity;
    const end = endDate ? new Date(endDate).getTime() : Infinity;

    return date >= start && date <= end;
  });
}

/**
 * Get filter summary for logging/debugging
 */
export function getFilterSummary(input: FilterInput): string {
  const activeFilters = [];

  if (input.searchTerm) activeFilters.push(`search: "${input.searchTerm}"`);
  if (input.status) activeFilters.push(`status: ${input.status}`);
  if (input.projeto) activeFilters.push(`projeto: ${input.projeto}`);
  if (input.dia) activeFilters.push(`dia: ${input.dia}`);
  if (input.semana) activeFilters.push(`semana: ${input.semana}`);
  if (input.mes) activeFilters.push(`mes: ${input.mes}`);
  if (input.ano) activeFilters.push(`ano: ${input.ano}`);
  if (input.sortBy) activeFilters.push(`sortBy: ${input.sortBy}`);

  return activeFilters.length > 0 ? activeFilters.join(' + ') : 'no filters';
}

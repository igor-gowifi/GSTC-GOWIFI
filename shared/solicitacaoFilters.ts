export const solicitacaoDateFields = ['solic_data_criacao', 'solic_data_atividade', 'solic_data_conclusao'] as const;
export type DateFieldType = typeof solicitacaoDateFields[number];

const saoPauloCalendar = new Intl.DateTimeFormat('en', {
  calendar: 'iso8601',
  numberingSystem: 'latn',
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getSolicitacaoCalendarDate(now = new Date()): string {
  const { year, month, day } = Object.fromEntries(
    saoPauloCalendar.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

export function getDateFieldFromSortBy(sortBy?: string): DateFieldType {
  if (sortBy?.includes('atividade')) return 'solic_data_atividade';
  if (sortBy?.includes('conclusao')) return 'solic_data_conclusao';
  return 'solic_data_criacao';
}

export function getDateFieldDisplayName(dateField: DateFieldType): string {
  if (dateField === 'solic_data_atividade') return 'Data de Atividade';
  if (dateField === 'solic_data_conclusao') return 'Data de Conclusão';
  return 'Data de Criação';
}

export const solicitacaoStatusDefaults = [
  'pendente', 'em programação', 'agendado', 'concluído', 'improdutivo', 'aguardando claro', 'cancelada',
] as const;

export const solicitacaoOverdueStatus = 'atrasado';
export const overdueCreationLimit = 3;

const legacyStatusKeys = new Map([
  ['pendentes', 'pendente'],
  ['em programacao', 'em programação'],
  ['em progresso', 'em programação'],
  ['atribuida', 'agendado'],
  ['atribuída', 'agendado'],
  ['atribuidas', 'agendado'],
  ['atribuídas', 'agendado'],
  ['atribuido', 'agendado'],
  ['atribuído', 'agendado'],
  ['concluido', 'concluído'],
  ['concluida', 'concluído'],
  ['concluída', 'concluído'],
  ['concluidas', 'concluído'],
  ['concluídas', 'concluído'],
  ['concluído/produtivo', 'concluído'],
  ['improdutivas', 'improdutivo'],
  ['cancelado', 'cancelada'],
]);

export function getSolicitacaoStatusKey(status?: string | null): string {
  const key = status?.normalize().toLowerCase().replace(/[\s_]+/g, ' ').trim();
  return key ? legacyStatusKeys.get(key) ?? key : 'desconhecido';
}

export function getSolicitacaoStatusLabel(status?: string | null): string {
  const key = getSolicitacaoStatusKey(status);
  if (key === 'aguardando claro') return 'Aguardando Claro';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function isSolicitacaoAtrasada(
  status?: string | null,
  dataAtividade?: string | null,
  today = getSolicitacaoCalendarDate(),
): boolean {
  const key = getSolicitacaoStatusKey(status);
  if (key === solicitacaoOverdueStatus) return true;
  if (key !== 'agendado' && key !== 'pendente') return false;
  if (!dataAtividade || !/^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(dataAtividade)) return false;
  return dataAtividade.slice(0, 10) < today;
}

export function getSolicitacaoDisplayStatusKey(
  status?: string | null,
  dataAtividade?: string | null,
  today = getSolicitacaoCalendarDate(),
): string {
  return isSolicitacaoAtrasada(status, dataAtividade, today)
    ? solicitacaoOverdueStatus
    : getSolicitacaoStatusKey(status);
}

export const solicitacaoSearchOptions = {
  keys: [
    { name: 'solic_nome', weight: 0.4 },
    { name: 'solic_projeto', weight: 0.3 },
    { name: 'solic_servico', weight: 0.2 },
    { name: 'solic_freshdesk', weight: 0.2 },
    { name: 'solic_contato_local', weight: 0.1 },
  ],
  threshold: 0.3,
  minMatchCharLength: 2,
};

export function canFilterByAssignee(role?: string) {
  return role === 'analista' || role === 'adminmaster';
}

export function canFilterByScheduler(role?: string) {
  return role === 'admin' || role === 'adminmaster';
}

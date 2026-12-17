import type { DateFieldType } from './solicitacaoFilters';

export type ExportFormat = 'csv' | 'xlsx';
export type ExportOptions =
  | { scope: 'all' | 'filtered' }
  | { scope: 'period'; campoData: DateFieldType; dataInicial?: string; dataFinal?: string };

type ExportValue = string | number | null | undefined;

export type SolicitacaoExportRow = Record<string, ExportValue> & {
  id: string | number;
  solic_data_criacao?: string | null;
  solic_data_atividade?: string | null;
  solic_data_conclusao?: string | null;
  solic_horario_chegada?: string | null;
  solic_horario_liberacao?: string | null;
  solic_horario_termino?: string | null;
};

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'UTC',
});

function formatDate(value: string | null | undefined) {
  // Calendar dates already represent the selected day and need no timezone conversion.
  const calendar = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (calendar) return `${calendar[3]}/${calendar[2]}/${calendar[1]}`;
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isNaN(timestamp) ? '-' : dateFormatter.format(timestamp);
}

function formatTime(value: string | null | undefined) {
  const time = value?.match(/(\d{1,2}):(\d{2})/);
  return time ? `${time[1].padStart(2, '0')}:${time[2]}` : '-';
}

export function toSolicitacaoExportRecord(row: SolicitacaoExportRow, number: number) {
  return {
    '#': number,
    'ID': row.id,
    'Nome da Atividade': row.solic_nome || '',
    'Projeto': row.solic_projeto || '',
    'Serviço': row.solic_servico || '',
    'Operadora': row.solic_operadora || '',
    'Ticket Freshdesk': row.solic_freshdesk || '',
    'Contato Local': row.solic_contato_local || '',
    'Rua': row.solic_rua || '',
    'Número': row.solic_numero || '',
    'Complemento': row.solic_complemento || '',
    'Bairro': row.solic_bairro || '',
    'Cidade': row.solic_cidade || '',
    'UF': row.solic_uf || '',
    'CEP': row.solic_cep || '',
    'Latitude': row.solic_latitude ?? '',
    'Longitude': row.solic_longitude ?? '',
    'Data de Criação': formatDate(row.solic_data_criacao),
    'Data da Atividade': formatDate(row.solic_data_atividade),
    'Hora da Atividade': row.solic_hora_atividade || '',
    'Data de Conclusão': formatDate(row.solic_data_conclusao),
    'Horário de Chegada': formatTime(row.solic_horario_chegada),
    'Horário de Liberação': formatTime(row.solic_horario_liberacao),
    'Horário de Término': formatTime(row.solic_horario_termino),
    'Status': row.solic_status || '',
    'Faturamento': row.solic_faturamento || '',
    'Técnico': row.solic_tecnico_nome || '',
    'CPF do Técnico': row.solic_tecnico_cpf || '',
    'Telefone do Técnico': row.solic_tecnico_telefone || '',
    'Empresa Parceira': row.solic_empresa_parceira || '',
    'Observações': row.solic_observacoes || '',
  };
}

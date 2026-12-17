const GRUPOS_PROJETO = [
  'WiFi Seguro',
  'Projetos Especiais',
  'Bradesco',
  'Bradesco - Fase2',
  'Bradesco - Migrações',
  'Atacadão',
  'Novamed',
  'Santander',
  'PUC-SP',
  'Hotelaria',
  'Telemedicina',
  'Escola Santa Maria',
  'Viasat',
  'Daiki Sushi'
] as const;

export const SERVICOS = [
  'Conjunta',
  'Desativação',
  'Instalação',
  'Suporte',
  'Troca de Endereço',
  'Vistoria',
] as const;

const OPERADORAS = [
  'Claro Empresas',
  'Hughes',
  'Gowifi',
  'ViaSat',
  'Outro'
] as const;

export function useSolicitacaoOptions() {
  return {
    GRUPOS_PROJETO,
    SERVICOS,
    OPERADORAS,
  };
}

// Tipos TypeScript derivados para reutilização no projeto
export type GrupoProjeto = (typeof GRUPOS_PROJETO)[number];
export type Servico = (typeof SERVICOS)[number];
export type Operadora = (typeof OPERADORAS)[number];

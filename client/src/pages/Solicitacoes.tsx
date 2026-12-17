import { useState, useMemo, useEffect} from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Eye, Loader2, ChevronLeft, ChevronRight } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { useFilters, type FilterState } from '@/hooks/useFilters';
import { UnifiedFilterPanel } from '@/components/UnifiedFilterPanel';
import { SolicitacoesExport } from '@/components/SolicitacoesExport';
import { ResponsavelAgendamento, ResponsavelSolicitacao, useAssignmentAvailability } from '@/components/SolicitacaoAssigneeSelect';
import { toast } from 'sonner';
import { useLocation, Link } from 'wouter';
import { formatDatePtBr } from '@/lib/dateFormatter';
import { useAuth } from '@/_core/hooks/useAuth';
import Fuse from 'fuse.js';
import {
  canFilterByAssignee, canFilterByScheduler, getSolicitacaoStatusKey, getSolicitacaoStatusLabel,
  isSolicitacaoAtrasada, solicitacaoOverdueStatus, solicitacaoSearchOptions,
} from '@shared/solicitacaoFilters';
import type { ExportFormat, ExportOptions } from '@shared/solicitacaoExport';
import { supabaseAuth } from '@/services/supabase-auth';

const ITEMS_PER_PAGE = 50;

type SortOption = 'data-criacao-desc' | 'data-criacao-asc' | 'data-atividade-desc' | 'data-atividade-asc' | 'data-conclusao-desc' | 'data-conclusao-asc' | 'status-asc' | 'status-desc';

type ResponsibilityFilterProps = {
  label: string;
  value?: string;
  options: { id: string; name: string }[];
  loading: boolean;
  error: boolean;
  onChange: (value?: string) => void;
};

function ResponsibilityFilter({ label, value, options, loading, error, onChange }: ResponsibilityFilterProps) {
  return (
    <Select value={value ?? 'all'} onValueChange={next => onChange(next === 'all' ? undefined : next)}>
      <SelectTrigger aria-label={label} className="h-9 w-full sm:w-auto sm:max-w-64">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{label}</SelectItem>
        {options.map(option => (
          <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>
        ))}
        {loading && <SelectItem value="loading" disabled>Carregando responsáveis…</SelectItem>}
        {error && <SelectItem value="error" disabled>Não foi possível carregar os responsáveis</SelectItem>}
      </SelectContent>
    </Select>
  );
}

export default function Solicitacoes() {
  const { user } = useAuth();
  const assignmentAvailability = useAssignmentAvailability(!!user);
  const canEditScheduling = Boolean(user && user.role !== 'analista');
  const schedulingAvailability = useAssignmentAvailability(canEditScheduling, 'agendamento');
  const [currentPage, setCurrentPage] = useState(1);
  const [exportFormat, setExportFormat] = useState<ExportFormat>();
  const showAssigneeFilter = canFilterByAssignee(user?.role);
  const showSchedulerFilter = canFilterByScheduler(user?.role);
  const [assigneeId, setAssigneeId] = useState<string>();
  const [schedulerId, setSchedulerId] = useState<string>();
  const assignees = trpc.solicitacoes.assignees.useQuery(undefined, {
    enabled: showAssigneeFilter && assignmentAvailability === 'available',
    staleTime: 60_000,
  });
  const schedulers = trpc.solicitacoes.schedulingAssignees.useQuery(undefined, {
    enabled: showSchedulerFilter && schedulingAvailability === 'available',
    staleTime: 60_000,
  });
  const [sortBy, setSortBy] = useState<SortOption>('data-criacao-desc');
  const [, navigate] = useLocation();
  const { filters, updateFilter, updateFilters, clearFilters, getActiveFilterCount, getActiveFilters } = useFilters();
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(filters.searchTerm || '');

  // Debounce search term
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(filters.searchTerm || '');
    }, 300);
    return () => clearTimeout(timer);
  }, [filters.searchTerm]);

  const requestFilters = {
    assigneeId: showAssigneeFilter && assignmentAvailability === 'available' ? assigneeId : undefined,
    schedulerId: showSchedulerFilter && schedulingAvailability === 'available' ? schedulerId : undefined,
    status: filters.status,
    projeto: filters.projeto,
    servico: filters.servico,
    cidade: filters.cidade,
    uf: filters.uf,
    dia: filters.dia,
    semana: filters.semana,
    sortBy,
    mes: filters.mes,
    ano: filters.ano,
    empresaParceira: filters.empresaParceira,
    dataAtividadeStart: filters.dataAtividadeStart,
    dataAtividadeEnd: filters.dataAtividadeEnd,
    dataCriacaoStart: filters.dataCriacaoStart,
    dataCriacaoEnd: filters.dataCriacaoEnd,
    dataConclusaoStart: filters.dataConclusaoStart,
    dataConclusaoEnd: filters.dataConclusaoEnd,
  };
  const { data: filteredSolicitacoes = [], isLoading } = trpc.solicitacoes.filter.useQuery(requestFilters);

  // Fuse.js fuzzy search
  const fuseSearchResults = useMemo(() => {
    if (!debouncedSearchTerm || debouncedSearchTerm.length < 1) {
      return filteredSolicitacoes;
    }

    const fuse = new Fuse(filteredSolicitacoes, solicitacaoSearchOptions);

    return fuse.search(debouncedSearchTerm).map((result) => result.item);
  }, [filteredSolicitacoes, debouncedSearchTerm]);

  // Sorting function
  const sortedSolicitacoes = useMemo(() => {
    const sorted = [...fuseSearchResults];
    switch (sortBy) {
      case 'data-criacao-desc':
        return sorted.sort((a, b) => new Date(b.solic_data_criacao || '').getTime() - new Date(a.solic_data_criacao || '').getTime());
      case 'data-criacao-asc':
        return sorted.sort((a, b) => new Date(a.solic_data_criacao || '').getTime() - new Date(b.solic_data_criacao || '').getTime());
      case 'data-atividade-desc':
        return sorted.sort((a, b) => new Date(b.solic_data_atividade || '').getTime() - new Date(a.solic_data_atividade || '').getTime());
      case 'data-atividade-asc':
        return sorted.sort((a, b) => new Date(a.solic_data_atividade || '').getTime() - new Date(b.solic_data_atividade || '').getTime());
      case 'data-conclusao-desc':
        return sorted.sort((a, b) => new Date(b.solic_data_conclusao || '').getTime() - new Date(a.solic_data_conclusao || '').getTime());
      case 'data-conclusao-asc':
        return sorted.sort((a, b) => new Date(a.solic_data_conclusao || '').getTime() - new Date(b.solic_data_conclusao || '').getTime());
      case 'status-asc':
        return sorted.sort((a, b) => (a.solic_status || '').localeCompare(b.solic_status || ''));
      case 'status-desc':
        return sorted.sort((a, b) => (b.solic_status || '').localeCompare(a.solic_status || ''));
      default:
        return sorted;
    }
  }, [fuseSearchResults, sortBy]);

  // Reset pagination when search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchTerm]);

  // Pagination
  const totalPages = Math.ceil(sortedSolicitacoes.length / ITEMS_PER_PAGE);
  const paginatedSolicitacoes = useMemo(() => {
    const startIdx = (currentPage - 1) * ITEMS_PER_PAGE;
    return sortedSolicitacoes.slice(startIdx, startIdx + ITEMS_PER_PAGE);
  }, [currentPage, sortedSolicitacoes]);

  const activeFilterCount = getActiveFilterCount();
  const activeFilters = getActiveFilters();
  const exportFilters = [...activeFilters];
  if (requestFilters.assigneeId) exportFilters.push('Responsável pela OS');
  if (requestFilters.schedulerId) exportFilters.push('Responsável pelo agendamento');

  function handlePanelFilterChange(nextFilters: Partial<FilterState>) {
    updateFilters(nextFilters);
    setCurrentPage(1);
  }

  function handleClearFilters() {
    clearFilters();
    setAssigneeId(undefined);
    setSchedulerId(undefined);
    setDebouncedSearchTerm('');
    setCurrentPage(1);
  }

  async function handleExport(options: ExportOptions, applyFilters: boolean): Promise<'downloaded' | 'empty'> {
    if (!exportFormat) throw new Error('Formato de exportação inválido');
    const { data: { session } } = await supabaseAuth.auth.getSession();
    if (!session?.access_token) throw new Error('Sessão indisponível');

    const selection = applyFilters ? { ...requestFilters, searchTerm: debouncedSearchTerm } : { sortBy };
    const response = await fetch(`/api/solicitacoes/export.${exportFormat}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ ...selection, ...options }),
    });
    if (response.status === 204) return 'empty';
    const expectedType = exportFormat === 'csv'
      ? 'text/csv'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith(expectedType)) {
      throw new Error('Falha na exportação de solicitações');
    }

    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = response.headers.get('Content-Disposition')?.match(/filename="(solicitacoes_[\dT-]+\.(?:csv|xlsx))"/)?.[1]
      ?? `solicitacoes.${exportFormat}`;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    toast.success('Download de solicitações iniciado.');
    return 'downloaded';
  }

  const getStatusColor = (status?: string | null) => {
    const normalizedStatus = getSolicitacaoStatusKey(status);
    switch(normalizedStatus) {
      case 'pendente':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200';
      case 'agendado':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200';
      case 'concluído':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
      case 'improdutivo':
        return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200';
    }
  };

  const handleViewDetails = (sol: any) => {
    navigate(`/detalhes/${sol.id}`, { replace: false });
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="w-full px-3 sm:px-4 md:px-6 py-4 md:py-6">
        {/* Header */}
        <div className="space-y-2 mb-6">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Solicitações</h1>
          <p className="text-sm md:text-base text-muted-foreground">Gerencie todas as solicitações técnicas do sistema</p>
        </div>

        {/* Filters on Mobile */}
        <div className="lg:hidden mb-6">
          <UnifiedFilterPanel
            filters={filters}
            onFilterChange={handlePanelFilterChange}
            onClearFilters={handleClearFilters}
            hasResponsibilityFilters={Boolean(assigneeId || schedulerId)}
            onExport={() => setExportFormat('xlsx')}
            onExportCsv={() => setExportFormat('csv')}
            currentSortBy={sortBy}
            showExportButton={true}
          />
        </div>

        {/* Main Layout */}
        <div className="flex gap-6 items-start">
          {/* Left Content Area */}
          <div className="flex-1 min-w-0 space-y-4">
            {/* Active Filters Badge */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap gap-2">
                {activeFilters.map((filter) => (
                  <Badge key={filter} variant="secondary">
                    {filter}
                  </Badge>
                ))}
              </div>
            )}

            {/* Search Field */}
            <div>
              <Input
                  placeholder="Buscar por nome, ticket, status..."
                value={filters.searchTerm || ''}
                onChange={event => updateFilter('searchTerm', event.target.value)}
                className="h-9 w-full"
              />
            </div>

            {/* Results Info and Sorting */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-muted-foreground">
                {sortedSolicitacoes.length > 0 ? (
                  <>
                    {((currentPage - 1) * ITEMS_PER_PAGE) + 1} - {Math.min(currentPage * ITEMS_PER_PAGE, sortedSolicitacoes.length)} de {sortedSolicitacoes.length}
                  </>
                ) : (
                  isLoading ? '' : 'Nenhuma solicitação encontrada'
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {showAssigneeFilter && assignmentAvailability === 'available' && (
                  <ResponsibilityFilter
                    label="Responsável pela OS"
                    value={assigneeId}
                    options={assignees.data ?? []}
                    loading={assignees.isPending}
                    error={assignees.isError}
                    onChange={value => {
                      setAssigneeId(value);
                      setCurrentPage(1);
                    }}
                  />
                )}
                {showSchedulerFilter && schedulingAvailability === 'available' && (
                  <ResponsibilityFilter
                    label="Responsável pelo agendamento"
                    value={schedulerId}
                    options={schedulers.data ?? []}
                    loading={schedulers.isPending}
                    error={schedulers.isError}
                    onChange={value => {
                      setSchedulerId(value);
                      setCurrentPage(1);
                    }}
                  />
                )}
                <label className="text-sm font-medium text-foreground">Classificar por:</label>
                <Select value={sortBy} onValueChange={(value) => {
                  setSortBy(value as SortOption);
                  setCurrentPage(1);
                }}>
                  <SelectTrigger className="w-48 h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="data-criacao-desc">Data de Criação (Recente)</SelectItem>
                    <SelectItem value="data-criacao-asc">Data de Criação (Antigo)</SelectItem>
                    <SelectItem value="data-atividade-desc">Data de Atividade (Recente)</SelectItem>
                    <SelectItem value="data-atividade-asc">Data de Atividade (Antigo)</SelectItem>
                    <SelectItem value="data-conclusao-desc">Data de Conclusão (Recente)</SelectItem>
                    <SelectItem value="data-conclusao-asc">Data de Conclusão (Antigo)</SelectItem>
                    <SelectItem value="status-asc">Status (A-Z)</SelectItem>
                    <SelectItem value="status-desc">Status (Z-A)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Loading State */}
            {isLoading && (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                <span className="ml-2 text-muted-foreground">Carregando solicitações...</span>
              </div>
            )}

            {/* Cards List */}
            {!isLoading && paginatedSolicitacoes.length > 0 && (
              <div className="space-y-3">
                {paginatedSolicitacoes.map((sol: any) => {
                  const atrasado = isSolicitacaoAtrasada(sol.solic_status, sol.solic_data_atividade);

                  return (
                    <Card 
                      key={sol.id} 
                      className={`p-4 transition-all hover:shadow-lg ${
                        atrasado 
                          ? 'border-l-4 border-l-red-600 border-red-500/30 bg-red-950/10' 
                          : ''
                      }`}
                    >
                      <div className="flex flex-col gap-4">
                        {/* Header Row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-sm md:text-base">{sol.solic_nome || 'Sem nome'}</h3>
                            <p className="text-xs text-muted-foreground">ID: {sol.id}</p>
                          </div>

                          {/* Badge do Status / Atrasado */}
                          {atrasado ? (
                            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-red-600 text-white shadow-sm">
                              {getSolicitacaoStatusKey(sol.solic_status) === solicitacaoOverdueStatus
                                ? 'Atrasado' : 'Agendado (Atrasado)'}
                            </span>
                          ) : (
                            <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusColor(sol.solic_status)}`}>
                              {sol.solic_status ? getSolicitacaoStatusLabel(sol.solic_status) : 'N/A'}
                            </span>
                          )}
                        </div>

                        {/* Details Grid */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                          <div>
                            <p className="text-muted-foreground">Projeto</p>
                            <p className="font-medium">{sol.solic_projeto || '-'}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Serviço</p>
                            <p className="font-medium">{sol.solic_servico || '-'}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Operadora</p>
                            <p className="font-medium">{sol.solic_operadora || '-'}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Ticket</p>
                            <p className="font-medium">{sol.solic_freshdesk || '-'}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Contato</p>
                            <p className="font-medium">{sol.solic_contato_local || '-'}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Data Criação</p>
                            <p className="font-medium">{formatDatePtBr(sol.solic_data_criacao)}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Data Atividade</p>
                            <p className={`font-medium ${atrasado ? 'text-red-500 font-bold' : ''}`}>
                              {formatDatePtBr(sol.solic_data_atividade)}
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Data Conclusão</p>
                            <p className="font-medium">{formatDatePtBr(sol.solic_data_conclusao)}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Aberta por</p>
                            <p className="font-medium break-words">{sol.creatorName || 'Não registrado'}</p>
                          </div>
                          <ResponsavelSolicitacao
                            availability={assignmentAvailability}
                            id={String(sol.id)}
                            assigneeId={sol.assigneeId}
                            assigneeName={sol.assigneeName}
                          />
                          <ResponsavelAgendamento
                            availability={schedulingAvailability}
                            editable={canEditScheduling}
                            id={String(sol.id)}
                            assigneeId={sol.schedulerId}
                            assigneeName={sol.schedulerName}
                          />
                          {user?.role !== 'analista' && (
                            <div>
                              <p className="text-muted-foreground">Faturamento</p>
                              <p className="font-medium">{sol.solic_faturamento || '-'}</p>
                            </div>
                          )}
                        </div>

                        {/* Technician Info */}
                        {sol.tecnico && (
                          <div className="border-t border-border pt-3 grid grid-cols-3 gap-3 text-xs">
                            <div>
                              <p className="text-muted-foreground">Técnico</p>
                              <p className="font-medium">{sol.tecnico.tec_nome || '-'}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Telefone</p>
                              <p className="font-medium">{sol.tecnico.tec_telefone || '-'}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">CPF</p>
                              <p className="font-medium">{sol.tecnico.tec_cpf || '-'}</p>
                            </div>
                          </div>
                        )}

                        {/* Action Button */}
                        <div className="flex justify-end gap-2 pt-2 border-t border-border">
                          <Button
                            variant="outline"
                            size="sm"
                            asChild
                            className="flex items-center gap-2"
                          >
                            <Link href={`/detalhes/${sol.id}`}>
                              <Eye className="w-4 h-4" />
                              Ver Detalhes
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}

            {/* Empty State */}
            {!isLoading && paginatedSolicitacoes.length === 0 && (
              <div className="text-center py-12">
                <p className="text-muted-foreground">Nenhuma solicitação encontrada</p>
              </div>
            )}

            {/* Pagination */}
            {!isLoading && totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 mt-6">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <span className="text-sm text-muted-foreground">
                  Página {currentPage} de {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>

          {/* Right Sidebar: Unified Filter Panel */}
          <aside aria-label="Filtros de solicitações" className="sticky top-6 hidden w-80 shrink-0 lg:block">
            <UnifiedFilterPanel
              scrollableSidebar
              filters={filters}
              currentSortBy={sortBy}
              onFilterChange={handlePanelFilterChange}
              onClearFilters={handleClearFilters}
              hasResponsibilityFilters={Boolean(assigneeId || schedulerId)}
              onExport={() => setExportFormat('xlsx')}
              onExportCsv={() => setExportFormat('csv')}
              showExportButton={true}
            />
          </aside>
        </div>
      </div>
      {exportFormat && (
        <SolicitacoesExport
          format={exportFormat}
          sortBy={sortBy}
          activeFilters={exportFilters}
          onClose={() => setExportFormat(undefined)}
          onExport={handleExport}
        />
      )}
    </div>
  );
}

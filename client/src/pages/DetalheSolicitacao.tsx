import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useLocation } from 'wouter';
import { useEffect, useState, useMemo } from 'react';
import { trpc } from '@/lib/trpc';
import { toast } from 'sonner';
import { formatDatePtBr, formatTimePtBr, formatDateTimePtBr } from '@/lib/dateFormatter';
import { Save, X, Trash2, Edit3, Copy, Send, ExternalLink } from 'lucide-react';
import { useAuth } from '@/_core/hooks/useAuth';
import { TechnicianSearchModal } from '@/components/TechnicianSearchModal';
import { ResponsavelAgendamento, ResponsavelSolicitacao, useAssignmentAvailability } from '@/components/SolicitacaoAssigneeSelect';
import { buscarEnderecoPorCEP, converterEnderecoViaCEP } from '@/utils/cepLookup';
import { aplicarMascaraCEP } from '@/utils/masks';
import { useSolicitacaoOptions } from '@/hooks/useSolicitacaoOptions';
import {
  getSolicitacaoStatusKey, getSolicitacaoStatusLabel, isSolicitacaoAtrasada,
  solicitacaoOverdueStatus, solicitacaoStatusDefaults,
} from '@shared/solicitacaoFilters';

export default function DetalheSolicitacao() {
  const { user } = useAuth();
  const assignmentAvailability = useAssignmentAvailability(!!user);
  const canEditScheduling = Boolean(user && user.role !== 'analista');
  const schedulingAvailability = useAssignmentAvailability(canEditScheduling, 'agendamento');
  const pathId = typeof window !== 'undefined' ? window.location.pathname.split('/').pop() : null;
  const [, setLocation] = useLocation();
  const [isEditMode, setIsEditMode] = useState(false);
  const [showTecnicoModal, setShowTecnicoModal] = useState(false);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [formData, setFormData] = useState<any>({});
  const [selectedTecnicoFromModal, setSelectedTecnicoFromModal] = useState<any>(null);
  const [modalCoords, setModalCoords] = useState({ latitude: 0, longitude: 0 });

  const { GRUPOS_PROJETO, SERVICOS, OPERADORAS } = useSolicitacaoOptions();
  
  const { data: solicitacaoData, isLoading: isLoadingSolicitacao } = trpc.solicitacoes.getById.useQuery(
    { id: pathId ?? '' },
    { enabled: Boolean(pathId) },
  );
  const solicitacao = solicitacaoData?.solic_ativo === false ? null : solicitacaoData;
  const { data: observedStatuses = [] } = trpc.solicitacoes.statusOptions.useQuery(undefined, { enabled: isEditMode });
  const { data: tecnicos = [] } = trpc.tecnicos.list.useQuery();
  const sendToFreshdesk = trpc.solicitacoes.sendToFreshdesk.useMutation();
  const deleteMutation = trpc.solicitacoes.delete.useMutation();
  const { data: nearbyTecnicos = [], isLoading: isLoadingTecnicos } = trpc.solicitacoes.findNearestTecnicos.useQuery(
    {
      latitude: modalCoords.latitude,
      longitude: modalCoords.longitude,
      limit: 10,
      sortBy: 'distance'
    },
    { enabled: showTecnicoModal && modalCoords.latitude !== 0 && modalCoords.longitude !== 0 }
  );

  const updateTecnicoMutation = trpc.tecnicos.update.useMutation();
  const [showEditTecnicoModal, setShowEditTecnicoModal] = useState(false);
  const [tecnicoFormData, setTecnicoFormData] = useState<any>({});
  const utils = trpc.useContext();

  // Carrega os dados atuais do técnico e abre o modal
  const handleOpenEditTecnico = () => {
    if (!tecnicoAssociado) return;
    setTecnicoFormData({
      id: tecnicoAssociado.id,
      tec_nome: tecnicoAssociado.tec_nome || '',
      tec_telefone: tecnicoAssociado.tec_telefone || '',
      tec_cpf: tecnicoAssociado.tec_cpf || '',
      tec_empresa_parceira: tecnicoAssociado.tec_empresa_parceira || '',
      tec_cep: tecnicoAssociado.tec_cep || '',
      tec_rua: tecnicoAssociado.tec_rua || '',
      tec_numero: tecnicoAssociado.tec_numero || '',
      tec_bairro: tecnicoAssociado.tec_bairro || '',
      tec_cidade: tecnicoAssociado.tec_cidade || '',
      tec_uf: tecnicoAssociado.tec_uf || '',
    });
    setShowEditTecnicoModal(true);
  };

  // Salva as alterações do técnico no banco de dados
  const handleSaveTecnico = async () => {
    const toastId = toast.loading('Atualizando técnico...');
    try {
      await updateTecnicoMutation.mutateAsync(tecnicoFormData);

      // Revalida as buscas de técnicos e da solicitação na hora
      await utils.tecnicos.invalidate();
      await utils.solicitacoes.invalidate();

      toast.success('Dados do técnico atualizados com sucesso!', { id: toastId });
      setShowEditTecnicoModal(false);
    } catch (error) {
      console.error('Erro ao atualizar técnico:', error);
      toast.error('Erro ao atualizar dados do técnico', { id: toastId });
    }
  };

  const tecnicoAssociado = useMemo(() => {
    if (!formData.solic_tecnico_id) return null;
    return tecnicos.find((t: any) => String(t.id) === String(formData.solic_tecnico_id));
  }, [formData.solic_tecnico_id, tecnicos]);

  // Memoized function to generate liberation text that updates whenever formData or tecnicoAssociado changes
  const textoLiberacao = useMemo(() => {
    return `Prezados,

Atividade agendada para dia ${formatDatePtBr(formData.solic_data_atividade)} às ${formatTimePtBr(formData.solic_hora_atividade)}

Segue os dados do técnico para a liberação

Nome: ${tecnicoAssociado?.tec_nome || 'N/A'}
CPF: ${tecnicoAssociado?.tec_cpf || 'N/A'}`;
  }, [formData.solic_data_atividade, formData.solic_hora_atividade, tecnicoAssociado]);

  // Memoized function to generate solicitation text that updates whenever formData changes
  const textoSolicitacao = useMemo(() => {
    return `Cliente: ${formData.solic_projeto || 'N/A'}
Localidade: ${formData.solic_nome || 'N/A'}
Serviço: ${formData.solic_servico || 'N/A'}
Operadora: ${formData.solic_operadora || 'N/A'}
Endereço: ${formData.solic_rua || 'N/A'} nº ${formData.solic_numero || 'N/A'}
BAIRRO: ${formData.solic_bairro || 'N/A'}
CIDADE: ${formData.solic_cidade || 'N/A'}
UF: ${formData.solic_uf || 'N/A'}
CEP: ${formData.solic_cep || 'N/A'}
DATA/HORA: ${formatDatePtBr(formData.solic_data_atividade)} às ${formatTimePtBr(formData.solic_hora_atividade)}
Ticket: ${formData.solic_freshdesk || 'N/A'}
OBS: ${formData.solic_observacoes || 'Levar notebook, 4g, patch cords, ferramentas como furadeira, parafusadeira.'}
Procurar por: ${formData.solic_contato_local || 'N/A'}
Técnico: ${tecnicoAssociado?.tec_nome || 'N/A'}`;
  }, [formData, tecnicoAssociado]);

  const faturamentoMapping: Record<string, string> = {
    'nao-pago': 'Não Pago',
    'Não Pago': 'Não Pago',
    'pago': 'Pago',
    'Pago': 'Pago',
  };

  useEffect(() => {
    if (solicitacao) {
      const mappedSolicitacao = {
        ...solicitacao,
        solic_faturamento: faturamentoMapping[solicitacao.solic_faturamento] || solicitacao.solic_faturamento,
      };
      setFormData(mappedSolicitacao);
    }
    // Atualiza o título da aba
    if (pathId) {
      document.title = `OS-${pathId} | GoWiFi`;
    } else {
      document.title = 'Detalhe da Solicitação | GoWiFi';
    }
  }, [solicitacao, pathId]);

  const handleEditToggle = () => {
    if (isEditMode) {
      handleSave();
    } else {
      setIsEditMode(true);
    }
  };

  const updateMutation = trpc.solicitacoes.update.useMutation();

  const handleSave = async () => {
    const toastId = toast.loading('Salvando alterações...');
    try {
      const updatePayload: any = { id: pathId! };
      
      if (formData.solic_nome) updatePayload.nomeAtividade = formData.solic_nome;
      if (formData.solic_projeto) updatePayload.grupoProjeto = formData.solic_projeto;
      if (formData.solic_servico) updatePayload.servico = formData.solic_servico;
      if (formData.solic_operadora) updatePayload.operadora = formData.solic_operadora;
      if (formData.solic_freshdesk) updatePayload.freshdeskTicket = formData.solic_freshdesk;
      if (formData.solic_contato_local) updatePayload.contatoLocal = formData.solic_contato_local;
      if (formData.solic_cep) {
        const cepLimpo = formData.solic_cep.replace(/\D/g, '');
        updatePayload.cep = cepLimpo.length === 8 ? `${cepLimpo.slice(0, 5)}-${cepLimpo.slice(5)}` : cepLimpo;
      }
      if (formData.solic_rua) updatePayload.rua = formData.solic_rua;
      if (formData.solic_numero) updatePayload.numero = formData.solic_numero;
      if (formData.solic_complemento) updatePayload.complemento = formData.solic_complemento;
      if (formData.solic_bairro) updatePayload.bairro = formData.solic_bairro;
      if (formData.solic_cidade) updatePayload.cidade = formData.solic_cidade;
      if (formData.solic_uf) updatePayload.uf = formData.solic_uf;
      const dataAtividade = formData.solic_data_atividade || null;
      if (dataAtividade !== (solicitacao?.solic_data_atividade || null)) {
        updatePayload.dataAtividade = dataAtividade;
      }
      if (formData.solic_hora_atividade) updatePayload.horaAtividade = formData.solic_hora_atividade;
      if (formData.solic_data_conclusao) updatePayload.dataConclusao = formData.solic_data_conclusao;
      if (getSolicitacaoStatusKey(formData.solic_status) !== getSolicitacaoStatusKey(solicitacao?.solic_status)) {
        updatePayload.status = formData.solic_status;
      }
      if (formData.solic_horario_chegada) updatePayload.horarioChegada = formData.solic_horario_chegada;
      if (formData.solic_horario_liberacao) updatePayload.horarioLiberacao = formData.solic_horario_liberacao;
      if (formData.solic_horario_termino) updatePayload.horarioTermino = formData.solic_horario_termino;
      
      // Calculate total hours if both arrival and departure times are set
      if (formData.solic_horario_chegada && formData.solic_horario_termino) {
        const [chegadaH, chegadaM] = (formData.solic_horario_chegada || '00:00').split(':').map(Number);
        const [terminoH, terminoM] = (formData.solic_horario_termino || '00:00').split(':').map(Number);
        const chegadaMinutos = chegadaH * 60 + chegadaM;
        const terminoMinutos = terminoH * 60 + terminoM;
        const diferencaMinutos = terminoMinutos >= chegadaMinutos 
          ? terminoMinutos - chegadaMinutos 
          : (24 * 60) - chegadaMinutos + terminoMinutos;
        const horas = Math.floor(diferencaMinutos / 60);
        const minutos = diferencaMinutos % 60;
        updatePayload.totalHoras = `${horas}h ${minutos}m`;
      }
      
      if (formData.solic_observacoes) updatePayload.observacoes = formData.solic_observacoes;
      if (formData.solic_faturamento) updatePayload.faturamento = formData.solic_faturamento;
      if (tecnicoAssociado) {
        updatePayload.tecnicoEscolhido = {
          id: tecnicoAssociado.id,
          nome: tecnicoAssociado.tec_nome,
          telefone: tecnicoAssociado.tec_telefone,
          cpf: tecnicoAssociado.tec_cpf
        };
      }
      
      await updateMutation.mutateAsync(updatePayload);
      void utils.solicitacoes.invalidate();
      toast.success('Solicitação atualizada com sucesso!', { id: toastId });
      setIsEditMode(false);
    } catch (error) {
      toast.error('Erro ao salvar solicitação', { id: toastId });
    }
  };

  const handleCancel = () => {
    if (solicitacao) {
      setFormData(solicitacao);
    }
    setIsEditMode(false);
  };

  const handleSelectTecnico = (tecnico: any) => {
    setFormData({
      ...formData,
      solic_tecnico_id: tecnico.id
    });
    toast.success(`Técnico ${tecnico.tec_nome} selecionado!`);
    setShowTecnicoModal(false);
  };

  const handleOpenTecnicoModal = async () => {
    // Use coordinates from formData, or calculate from address if needed
    const lat = parseFloat(formData.solic_latitude) || -23.5505;
    const lon = parseFloat(formData.solic_longitude) || -46.6333;
    setModalCoords({ latitude: lat, longitude: lon });
    setShowTecnicoModal(true);
  };

  const handleDelete = async () => {
    if (!solicitacao || !confirm('Tem certeza que deseja deletar esta solicitação?')) return;
    const toastId = toast.loading('Deletando solicitação...');
    try {
      await deleteMutation.mutateAsync({ id: String(solicitacao.id) });
      void utils.solicitacoes.invalidate();
      toast.success('Solicitação deletada com sucesso!', { id: toastId });
      setLocation('/solicitacoes');
    } catch (error) {
      console.error('Erro ao deletar solicitação:', error);
      toast.error('Erro ao deletar solicitação', { id: toastId });
    }
  };

  const handleFieldChange = (field: string, value: any) => {
    setFormData({
      ...formData,
      [field]: value
    });
    
    if (field === 'solic_cep' && value && value.length === 8) {
      handleBuscarCEP(value);
    }
  };
  
  const handleCEPChange = (value: string) => {
    const maskedCEP = aplicarMascaraCEP(value);
    setFormData((prev: any) => ({
      ...prev,
      solic_cep: maskedCEP
    }));
    
    const cepLimpo = maskedCEP.replace(/\D/g, '');
    if (cepLimpo.length === 8) {
      handleBuscarCEP(cepLimpo);
    }
  };
  
  const handleBuscarCEP = async (cepLimpo: string) => {
    if (cepLimpo.length !== 8) return;
    
    try {
      const endereco = await buscarEnderecoPorCEP(cepLimpo);
      if (endereco) {
        const enderecoConvertido = converterEnderecoViaCEP(endereco);
        setFormData((prev: any) => ({
          ...prev,
          solic_rua: enderecoConvertido.rua,
          solic_bairro: enderecoConvertido.bairro,
          solic_cidade: enderecoConvertido.cidade,
          solic_uf: enderecoConvertido.uf,
        }));
        toast.success('Endereco encontrado!');
      } else {
        toast.error('CEP nao encontrado');
      }
    } catch (error) {
      console.error('Erro ao buscar CEP:', error);
      toast.error('Erro ao buscar CEP');
    }
  };

  const statusKey = formData.solic_status ? getSolicitacaoStatusKey(formData.solic_status) : '';
  const statusOptions = new Set<string>([
    ...solicitacaoStatusDefaults,
    ...observedStatuses.filter(status => status !== solicitacaoOverdueStatus && status !== 'desconhecido'),
  ]);
  if (solicitacao?.solic_status) statusOptions.add(getSolicitacaoStatusKey(solicitacao.solic_status));
  const atrasada = statusKey !== solicitacaoOverdueStatus &&
    isSolicitacaoAtrasada(formData.solic_status, formData.solic_data_atividade);
  const faturamentoOptions = ['Pago', 'Não Pago'];

  if (isLoadingSolicitacao) {
    return <p className="p-6 text-center text-muted-foreground">Carregando solicitação…</p>;
  }

  if (!solicitacao) {
    return (
      <div className="min-h-screen bg-gray-50 p-6 flex items-center justify-center">
        <Card className="p-8 text-center">
          <p className="text-gray-600 mb-4">Solicitação não encontrada</p>
          <Button onClick={() => setLocation('/solicitacoes')}>Voltar</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="px-3 sm:px-4 md:px-6 py-4 md:py-6 space-y-4 md:space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-4 flex-wrap">
            <Button variant="ghost" size="sm" onClick={() => setLocation('/solicitacoes')}>← Voltar</Button>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight">OS-{String(pathId).substring(0, 5)}</h1>
          </div>
          <div className="flex gap-2 flex-wrap">
            {!isEditMode && (
              <Button 
                variant="outline"
                size="sm"
                onClick={handleEditToggle}
                className="flex items-center gap-2"
              >
                <Edit3 className="w-4 h-4" />
                <span className="hidden sm:inline">Editar</span>
              </Button>
            )}
            {isEditMode && (
              <>
                <Button 
                  variant="default"
                  size="sm"
                  onClick={handleEditToggle}
                  disabled={updateMutation.isPending || deleteMutation.isPending}
                  className="flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span className="hidden sm:inline">Salvar</span>
                </Button>
                <Button 
                  variant="outline"
                  size="sm"
                  onClick={handleCancel}
                  className="flex items-center gap-2"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">Cancelar</span>
                </Button>
              </>
            )}
            <Button 
              variant="destructive"
              size="sm"
              onClick={handleDelete}
              disabled={deleteMutation.isPending || updateMutation.isPending}
              className="flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">Deletar</span>
            </Button>
          </div>
        </div>

        {/* Main Content - Two Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left Column - Solicitação Info */}
          <div className="space-y-4">
            <Card className="p-6">
              <h2 className="text-xl font-bold mb-4 text-blue-600">Informações da Solicitação</h2>

              <div className="grid grid-cols-1 gap-4 mb-4 text-sm sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <p className="text-muted-foreground">Aberta por</p>
                  <p className="mt-1 font-medium break-words">{solicitacao.creatorName || 'Não registrado'}</p>
                </div>
                <ResponsavelSolicitacao
                  availability={assignmentAvailability}
                  id={String(solicitacao.id)}
                  assigneeId={solicitacao.assigneeId}
                  assigneeName={solicitacao.assigneeName}
                  disabled={isEditMode}
                />
                <ResponsavelAgendamento
                  availability={schedulingAvailability}
                  editable={canEditScheduling}
                  id={String(solicitacao.id)}
                  assigneeId={solicitacao.schedulerId}
                  assigneeName={solicitacao.schedulerName}
                  disabled={isEditMode}
                />
              </div>
              
              {/* Nome Atividade */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Nome da Atividade</label>
                {isEditMode ? (
                  <Input 
                    value={formData.solic_nome || ''} 
                    onChange={(e) => handleFieldChange('solic_nome', e.target.value)}
                    placeholder="Nome da atividade"
                    className="mt-1"
                  />
                ) : (
                  <p className="text-foreground mt-1">{formData.solic_nome || '-'}</p>
                )}
              </div>

              {/* Projeto */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Projeto</label>
                {isEditMode ? (
                  <Select value={formData.solic_projeto || ''} onValueChange={(value) => handleFieldChange('solic_projeto', value)}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Selecione um projeto" />
                    </SelectTrigger>
                    <SelectContent>
                      {GRUPOS_PROJETO.map(grupo => (
                        <SelectItem key={grupo} value={grupo}>{grupo}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-foreground mt-1">{formData.solic_projeto || '-'}</p>
                )}
              </div>

              {/* Serviço */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Serviço</label>
                {isEditMode ? (
                  <Select value={formData.solic_servico || ''} onValueChange={(value) => handleFieldChange('solic_servico', value)}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Selecione um serviço" />
                    </SelectTrigger>
                    <SelectContent>
                      {SERVICOS.map(servico => (
                        <SelectItem key={servico} value={servico}>{servico}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-foreground mt-1">{formData.solic_servico || '-'}</p>
                )}
              </div>

              {/* Operadora */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Operadora</label>
                {isEditMode ? (
                  <Select value={formData.solic_operadora || ''} onValueChange={(value) => handleFieldChange('solic_operadora', value)}>
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Selecionar operadora" />
                    </SelectTrigger>
                    <SelectContent>
                      {OPERADORAS.map((op) => (
                        <SelectItem key={op} value={op}>{op}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-foreground mt-1">{formData.solic_operadora || '-'}</p>
                )}
              </div>

              {/* Freshdesk Ticket */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Freshdesk Ticket</label>
                {isEditMode ? (
                  <Input 
                    value={formData.solic_freshdesk || ''} 
                    onChange={(e) => handleFieldChange('solic_freshdesk', e.target.value)}
                    placeholder="Ticket"
                    className="mt-1"
                  />
                ) : (
                  <p className="text-foreground mt-1">{formData.solic_freshdesk || '-'}</p>
                )}
              </div>

              {/* Contato Local */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Contato Local</label>
                {isEditMode ? (
                  <Input 
                    value={formData.solic_contato_local || ''} 
                    onChange={(e) => handleFieldChange('solic_contato_local', e.target.value)}
                    placeholder="Contato"
                    className="mt-1"
                  />
                ) : (
                  <p className="text-foreground mt-1">{formData.solic_contato_local || '-'}</p>
                )}
              </div>

              {/* Data de Criação */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Data de Criação</label>
                <p className="text-foreground mt-1">{formatDatePtBr(formData.solic_data_criacao)}</p>
              </div>

              {/* Data Atividade */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Data da Atividade</label>
                {isEditMode ? (
                  <Input 
                    type="date"
                    value={formData.solic_data_atividade?.slice(0, 10) || ''}
                    onChange={(e) => handleFieldChange('solic_data_atividade', e.target.value)}
                    className="mt-1"
                  />
                ) : (
                  <p className="text-foreground mt-1">{formatDatePtBr(formData.solic_data_atividade)}</p>
                )}
              </div>

              {/* Hora Atividade */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Hora da Atividade</label>
                {isEditMode ? (
                  <Input 
                    type="time"
                    value={formData.solic_hora_atividade || ''} 
                    onChange={(e) => handleFieldChange('solic_hora_atividade', e.target.value)}
                    className="mt-1"
                  />
                ) : (
                  <p className="text-foreground mt-1">{formatTimePtBr(formData.solic_hora_atividade)}</p>
                )}
              </div>

              {/* Endereço Fields */}
              <div className="border-t pt-4 mt-4">
                <h3 className="font-semibold text-muted-foreground mb-3">Endereço</h3>
                
                {/* CEP */}
                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">CEP</label>
                  {isEditMode ? (
                    <Input 
                      value={formData.solic_cep || ''} 
                      onChange={(e) => handleCEPChange(e.target.value)}
                      placeholder="00000-000"
                      maxLength={9}
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-foreground mt-1">{formData.solic_cep || '-'}</p>
                  )}
                </div>

                {/* Rua */}
                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">Rua</label>
                  {isEditMode ? (
                    <Input 
                      value={formData.solic_rua || ''} 
                      onChange={(e) => handleFieldChange('solic_rua', e.target.value)}
                      placeholder="Digite a rua"
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-foreground mt-1">{formData.solic_rua || '-'}</p>
                  )}
                </div>

                {/* Número e Complemento */}
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Número</label>
                    {isEditMode ? (
                      <Input 
                        value={formData.solic_numero || ''} 
                        onChange={(e) => handleFieldChange('solic_numero', e.target.value)}
                        placeholder="Ex: 123"
                        className="mt-1"
                      />
                    ) : (
                      <p className="text-foreground mt-1">{formData.solic_numero || '-'}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Complemento</label>
                    {isEditMode ? (
                      <Input 
                        value={formData.solic_complemento || ''} 
                        onChange={(e) => handleFieldChange('solic_complemento', e.target.value)}
                        placeholder="Ex: Apto 101"
                        className="mt-1"
                      />
                    ) : (
                      <p className="text-foreground mt-1">{formData.solic_complemento || '-'}</p>
                    )}
                  </div>
                </div>

                {/* Bairro */}
                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">Bairro</label>
                  {isEditMode ? (
                    <Input 
                      value={formData.solic_bairro || ''} 
                      onChange={(e) => handleFieldChange('solic_bairro', e.target.value)}
                      placeholder="Digite o bairro"
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-foreground mt-1">{formData.solic_bairro || '-'}</p>
                  )}
                </div>

                {/* Cidade e UF */}
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Cidade</label>
                    {isEditMode ? (
                      <Input 
                        value={formData.solic_cidade || ''} 
                        onChange={(e) => handleFieldChange('solic_cidade', e.target.value)}
                        placeholder="Digite a cidade"
                        className="mt-1"
                      />
                    ) : (
                      <p className="text-foreground mt-1">{formData.solic_cidade || '-'}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">UF</label>
                    {isEditMode ? (
                      <Input 
                        value={formData.solic_uf || ''} 
                        onChange={(e) => handleFieldChange('solic_uf', e.target.value)}
                        placeholder="UF"
                        className="mt-1"
                        maxLength={2}
                      />
                    ) : (
                      <p className="text-foreground mt-1">{formData.solic_uf || '-'}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Status */}
              <div className="mb-4 border-t pt-4">
                <div className="flex items-center gap-2">
                  <label className="text-sm font-semibold text-muted-foreground">Status</label>
                  {atrasada && <Badge variant="destructive">Atrasado</Badge>}
                </div>
                {isEditMode ? (
                  <Select value={statusKey} onValueChange={value => handleFieldChange('solic_status', getSolicitacaoStatusLabel(value))}>
                    <SelectTrigger className="mt-1" aria-label="Status">
                      <SelectValue placeholder="Selecionar status" />
                    </SelectTrigger>
                    <SelectContent>
                      {[...statusOptions].map(status => (
                        <SelectItem key={status} value={status}>{getSolicitacaoStatusLabel(status)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-foreground mt-1">{statusKey ? getSolicitacaoStatusLabel(statusKey) : '-'}</p>
                )}
              </div>

              {/* Data Conclusão */}
              <div className="mb-4">
                <label className="text-sm font-semibold text-muted-foreground">Data de Conclusão</label>
                {isEditMode ? (
                  <Input 
                    type="date"
                    value={formData.solic_data_conclusao || ''} 
                    onChange={(e) => handleFieldChange('solic_data_conclusao', e.target.value)}
                    className="mt-1"
                  />
                ) : (
                  <p className="text-foreground mt-1">{formatDatePtBr(formData.solic_data_conclusao)}</p>
                )}
              </div>

              {/* Faturamento - Oculto para Analista */}
              {user?.role !== 'analista' && (
                <div className="mb-4">
                  <label className="text-sm font-semibold text-muted-foreground">Faturamento</label>
                  {isEditMode ? (
                    <Select value={formData.solic_faturamento || 'Não Pago'} onValueChange={(value) => handleFieldChange('solic_faturamento', value)}>
                      <SelectTrigger className="mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {faturamentoOptions.map(option => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-foreground mt-1">{formData.solic_faturamento || '-'}</p>
                  )}
                </div>
              )}

              {/* Horários */}
              <div className="border-t pt-4 mt-4">
                <h3 className="font-semibold text-muted-foreground mb-3">Horários</h3>
                
                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">Horário de Chegada</label>
                  {isEditMode ? (
                    <Input 
                      type="time"
                      value={formData.solic_horario_chegada || ''} 
                      onChange={(e) => handleFieldChange('solic_horario_chegada', e.target.value)}
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-foreground mt-1">{formatTimePtBr(formData.solic_horario_chegada)}</p>
                  )}
                </div>

                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">Horário de Liberação</label>
                  {isEditMode ? (
                    <Input 
                      type="time"
                      value={formData.solic_horario_liberacao || ''} 
                      onChange={(e) => handleFieldChange('solic_horario_liberacao', e.target.value)}
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-foreground mt-1">{formatTimePtBr(formData.solic_horario_liberacao)}</p>
                  )}
                </div>

                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">Horário de Término</label>
                  {isEditMode ? (
                    <Input 
                      type="time"
                      value={formData.solic_horario_termino || ''} 
                      onChange={(e) => handleFieldChange('solic_horario_termino', e.target.value)}
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-foreground mt-1">{formatTimePtBr(formData.solic_horario_termino)}</p>
                  )}
                </div>

                {/* Total de Horas Trabalhadas */}
                <div className="mb-3">
                  <label className="text-sm font-semibold text-muted-foreground">Total de Horas Trabalhadas</label>
                  <p className="text-foreground mt-1">
                    {formData.solic_horario_chegada && formData.solic_horario_termino 
                      ? (() => {
                          const [chegadaH, chegadaM] = (formData.solic_horario_chegada || '00:00').split(':').map(Number);
                          const [terminoH, terminoM] = (formData.solic_horario_termino || '00:00').split(':').map(Number);
                          const chegadaMinutos = chegadaH * 60 + chegadaM;
                          const terminoMinutos = terminoH * 60 + terminoM;
                          const diferencaMinutos = terminoMinutos >= chegadaMinutos 
                            ? terminoMinutos - chegadaMinutos 
                            : (24 * 60) - chegadaMinutos + terminoMinutos;
                          const horas = Math.floor(diferencaMinutos / 60);
                          const minutos = diferencaMinutos % 60;
                          return `${horas}h ${minutos}m`;
                        })()
                      : '-'
                    }
                  </p>
                </div>
              </div>

              {/* Observações */}
              <div className="mb-4 border-t pt-4">
                <label className="text-sm font-semibold text-muted-foreground">Observações</label>
                {isEditMode ? (
                  <Textarea 
                    value={formData.solic_observacoes || ''} 
                    onChange={(e) => handleFieldChange('solic_observacoes', e.target.value)}
                    placeholder="Observações"
                    className="mt-1 min-h-24"
                  />
                ) : (
                  <p className="text-foreground mt-1 whitespace-pre-wrap">{formData.solic_observacoes || '-'}</p>
                )}
              </div>
            </Card>

            {/* Texto de Solicitação */}
            <Card className="p-6">
              <h2 className="text-xl font-bold mb-4 text-blue-600">Texto de Solicitação</h2>
              <div className="bg-gray-50 p-4 rounded border text-sm whitespace-pre-wrap mb-4">
                {textoSolicitacao}
              </div>
              <Button 
                onClick={() => {
                  navigator.clipboard.writeText(textoSolicitacao);
                  toast.success('Texto de solicitação copiado para a área de transferência!');
                }}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-2"
              >
                <Copy size={18} />
                Copiar Texto
              </Button>
            </Card>
          </div>

          {/* Right Column - Técnico Info */}
          <div className="space-y-4">
            {/* Técnico Associado */}
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-blue-600">Informações do Técnico</h2>
                {tecnicoAssociado && (
                  <div className="flex gap-2">
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={handleOpenEditTecnico}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar Técnico
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="sm"
                      onClick={() => window.open(`/tecnicos/${tecnicoAssociado.id}`, '_blank')}
                      title="Abrir cadastro completo em nova aba"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </div>
    
              {tecnicoAssociado ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Nome</label>
                    <p className="text-lg font-bold">{tecnicoAssociado.tec_nome}</p>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Telefone</label>
                    <p className="text-lg font-bold">{tecnicoAssociado.tec_telefone}</p>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">CPF</label>
                    <p className="text-lg font-bold">{tecnicoAssociado.tec_cpf}</p>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Endereço</label>
                    <p className="text-sm">{tecnicoAssociado.tec_rua}, {tecnicoAssociado.tec_numero} - {tecnicoAssociado.tec_bairro}, {tecnicoAssociado.tec_cidade}/{tecnicoAssociado.tec_uf}</p>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Empresa Parceira</label>
                    <p className="text-lg font-bold">{tecnicoAssociado.tec_empresa_parceira}</p>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground">Avaliação</label>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-lg font-bold text-blue-600">
                        {(tecnicoAssociado.tec_avaliacao || 0).toFixed(2)}
                      </span>
                      <span className="text-sm text-muted-foreground">/5.0</span>
                    </div>
                  </div>
                  {isEditMode && user?.role !== 'analista' && (
                    <Button 
                      onClick={handleOpenTecnicoModal}
                      className="w-full mt-4 bg-blue-600 hover:bg-blue-700"
                    >
                      🔍 Buscar Técnico Próximo
                    </Button>
                )}
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-gray-600 mb-4">Nenhum técnico associado</p>
                {isEditMode && user?.role !== 'analista' && (
                  <Button 
                    onClick={handleOpenTecnicoModal}
                    className="w-full bg-blue-600 hover:bg-blue-700"
                  >
                    🔍 Buscar Técnico Próximo
                  </Button>
                )}
              </div>
            )}
          </Card>

            {/* Texto de Liberação */}
            <Card className="p-6">
              <h2 className="text-xl font-bold mb-4 text-blue-600">Texto de Liberação</h2>
              <div className="bg-gray-50 p-4 rounded border text-sm whitespace-pre-wrap mb-4">
                {textoLiberacao}
              </div>
              <div className="flex gap-2">
                <Button 
                  onClick={() => {
                    navigator.clipboard.writeText(textoLiberacao);
                    toast.success('Texto copiado para a área de transferência!');
                  }}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-2"
                >
                  <Copy size={18} />
                  Copiar Texto
                </Button>
                <Button 
                  onClick={async () => {
                    if (!formData.solic_freshdesk) {
                      toast.error('Nenhum ticket Freshdesk vinculado!');
                      return;
                    }
                    if (!tecnicoAssociado) {
                      toast.error('Nenhum técnico selecionado!');
                      return;
                    }
                    try {
                      await sendToFreshdesk.mutateAsync({
                        ticketId: parseInt(formData.solic_freshdesk),
                        data: formData.solic_data_atividade || '',
                        hora: formData.solic_hora_atividade || '',
                        tecnicoNome: tecnicoAssociado.tec_nome || '',
                        tecnicoCpf: tecnicoAssociado.tec_cpf || '',
                      });
                      setShowSuccessDialog(true);
                      toast.success('Liberação enviada ao Freshdesk com sucesso!');
                    } catch (error) {
                      toast.error('Erro ao enviar ao Freshdesk');
                      console.error(error);
                    }
                  }}
                  disabled={sendToFreshdesk.isPending}
                  className="flex-1 bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {sendToFreshdesk.isPending ? (
                    <>
                      <div className="animate-spin"><Send size={18} /></div>
                      Enviando...
                    </>
                  ) : (
                    <>
                      <Send size={18} />
                      Enviar ao Freshdesk
                    </>
                  )}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </div>

      {/* Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-green-600 flex items-center gap-2">
              <Send size={24} />
              Liberacao Enviada!
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="bg-green-50 p-4 rounded-lg border border-green-200">
              <p className="text-green-800 font-semibold mb-2">Informacoes do Envio:</p>
              <ul className="space-y-2 text-sm text-green-700">
                <li><strong>Ticket:</strong> #{formData.solic_freshdesk}</li>
                <li><strong>Tecnico:</strong> {tecnicoAssociado?.tec_nome || 'N/A'}</li>
                <li><strong>Data:</strong> {formatDatePtBr(formData.solic_data_atividade)}</li>
                <li><strong>Hora:</strong> {formatTimePtBr(formData.solic_hora_atividade)}</li>
              </ul>
            </div>
            <p className="text-gray-600 text-sm">
              A liberacao foi enviada com sucesso para o ticket Freshdesk.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => setShowSuccessDialog(false)}
              className="bg-green-600 hover:bg-green-700 text-white"
            >
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal de Edição Rápida do Técnico */}
      <Dialog open={showEditTecnicoModal} onOpenChange={setShowEditTecnicoModal}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-blue-600">Editar Dados do Técnico</DialogTitle>
            <DialogDescription>
              Atualize as informações cadastrais do técnico sem sair da ordem de serviço.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label className="text-sm font-semibold text-muted-foreground">Nome Completo</label>
              <Input 
                value={tecnicoFormData.tec_nome || ''} 
                onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_nome: e.target.value })}
                className="mt-1"
                placeholder="Nome do técnico"
              />
            </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-semibold text-muted-foreground">Telefone</label>
              <Input 
                value={tecnicoFormData.tec_telefone || ''} 
                onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_telefone: e.target.value })}
                className="mt-1"
                placeholder="(00) 00000-0000"
              />
            </div>
          <div>
            <label className="text-sm font-semibold text-muted-foreground">CPF</label>
            <Input 
              value={tecnicoFormData.tec_cpf || ''} 
              onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_cpf: e.target.value })}
              className="mt-1"
              placeholder="000.000.000-00"
            />
          </div>
        </div>

        <div>
          <label className="text-sm font-semibold text-muted-foreground">Empresa Parceira</label>
          <Input 
            value={tecnicoFormData.tec_empresa_parceira || ''} 
            onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_empresa_parceira: e.target.value })}
            className="mt-1"
            placeholder="Nome da empresa parceira"
          />
        </div>

        <div className="border-t pt-3 mt-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">Endereço do Técnico</h4>

          <div className="grid grid-cols-3 gap-2 mb-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">CEP</label>
            <Input 
              value={tecnicoFormData.tec_cep || ''} 
              onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_cep: e.target.value })}
              className="mt-1"
              placeholder="00000-000"
            />
          </div>
          <div className="col-span-2">
            <label className="text-xs font-medium text-muted-foreground">Rua</label>
            <Input 
              value={tecnicoFormData.tec_rua || ''} 
              onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_rua: e.target.value })}
              className="mt-1"
              placeholder="Nome da rua"
            />
          </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Número</label>
              <Input 
                value={tecnicoFormData.tec_numero || ''} 
                onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_numero: e.target.value })}
                className="mt-1"
                placeholder="Nº"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
            <label className="text-xs font-medium text-muted-foreground">Bairro</label>
            <Input 
              value={tecnicoFormData.tec_bairro || ''} 
              onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_bairro: e.target.value })}
              className="mt-1"
              placeholder="Bairro"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Cidade</label>
            <Input 
              value={tecnicoFormData.tec_cidade || ''} 
              onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_cidade: e.target.value })}
              className="mt-1"
              placeholder="Cidade"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">UF</label>
            <Input 
              value={tecnicoFormData.tec_uf || ''} 
              onChange={(e) => setTecnicoFormData({ ...tecnicoFormData, tec_uf: e.target.value })}
              className="mt-1"
              placeholder="UF"
              maxLength={2}
            />
          </div>
        </div>
      </div>
    </div>

    <div className="flex justify-end gap-2 pt-3 border-t">
      <Button variant="outline" onClick={() => setShowEditTecnicoModal(false)}>
        Cancelar
      </Button>
      <Button 
        onClick={handleSaveTecnico} 
        disabled={updateTecnicoMutation.isPending}
        className="bg-blue-600 hover:bg-blue-700 text-white"
      >
        {updateTecnicoMutation.isPending ? 'Salvando...' : 'Salvar Alterações'}
      </Button>
    </div>
  </DialogContent>
</Dialog>

      {/* Technician Search Modal */}
      <TechnicianSearchModal
        isOpen={showTecnicoModal}
        onClose={() => setShowTecnicoModal(false)}
        onSelectTechnician={handleSelectTecnico}
        technicians={nearbyTecnicos}
        allTechnicians={tecnicos}
        isLoading={isLoadingTecnicos}
        currentTechnicianId={formData.solic_tecnico_id}
      />
    </div>
  );
}

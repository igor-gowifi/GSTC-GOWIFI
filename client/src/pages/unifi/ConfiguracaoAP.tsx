import { ModalRegrasSite } from './components/ModalRegrasSite';
import React, { useState, useEffect, useMemo } from 'react';
import { trpc } from '@/lib/trpc';
import {
  Wifi,
  RefreshCw,
  Search,
  Plus,
  Minus,
  Settings2,
  Terminal,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Shield,
  Globe,
  Layers,
  Trash2,
  ArrowRightLeft,
} from 'lucide-react';

type ActiveTab = 'ativacao' | 'suporte' | 'diagnostico';

function applyVars(pattern: string, vars: Record<string, string>) {
  let result = pattern;
  for (const [k, v] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{${k}\\}`, 'gi'), v);
  }
  return result.trim();
}

export const ConfiguracaoAP: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ativacao');
  const [logs, setLogs] = useState<string[]>([]);

  // Dados do usuário logado (para exibir botão Admin Master)
  const { data: currentUser } = trpc.auth.me.useQuery();
  const isAdminMaster = currentUser?.role === 'adminmaster';

  // Perfis de Site cadastrados no banco
  const {
    data: profiles = [],
    isLoading: loadingProfiles,
    refetch: refetchProfiles,
  } = trpc.unifi.listProfiles.useQuery();

  const seedMutation = trpc.unifi.seedDefaultProfile.useMutation({
    onSuccess: (res) => {
      setLogs([res.message]);
      refetchProfiles();
    },
    onError: (err) => setLogs([`❌ ERRO ao criar perfil padrão: ${err.message}`]),
  });

  const [showModalRegras, setShowModalRegras] = useState(false);

  // =========================================================================
  // ABA 1: NOVA ATIVAÇÃO
  // =========================================================================
  const [selectedProfileId, setSelectedProfileId] = useState<number | ''>('');
  const [codigo, setCodigo] = useState('');
  const [uf, setUf] = useState('SP');
  const [nomeLocal, setNomeLocal] = useState('');
  const [nomeEditado, setNomeEditado] = useState('');
  const [isNomeManual, setIsNomeManual] = useState(false);
  const [qtdAps, setQtdAps] = useState(1);
  const [macs, setMacs] = useState<string[]>(['']);

  useEffect(() => {
    if (profiles.length > 0 && selectedProfileId === '') {
      const def = profiles.find((p: any) => p.isDefault) || profiles[0];
      setSelectedProfileId(def.id);
    }
  }, [profiles, selectedProfileId]);

  const activeProfile = useMemo(
    () => profiles.find((p: any) => p.id === Number(selectedProfileId)) || null,
    [profiles, selectedProfileId]
  );

  const vars = useMemo(
    () => ({
      CODIGO: codigo || 'XXXX',
      UF: uf.toUpperCase() || 'UF',
      NOME: nomeLocal.toUpperCase().trim() || 'LOCAL',
    }),
    [codigo, uf, nomeLocal]
  );

  useEffect(() => {
    if (activeProfile && !isNomeManual) {
      setNomeEditado(applyVars(activeProfile.apNamePattern, vars));
    }
  }, [activeProfile, vars, isNomeManual]);

  const handleQtdApsChange = (val: number) => {
    const num = Math.max(1, val);
    setQtdAps(num);
    setMacs((prev) => {
      const next = [...prev];
      if (num > next.length) {
        while (next.length < num) next.push('');
      } else {
        next.length = num;
      }
      return next;
    });
  };

  const provisionMutation = trpc.unifi.provisionNewLocation.useMutation({
    onSuccess: (data) => setLogs(data.logs),
    onError: (err) => setLogs((prev) => [...prev, `❌ ERRO: ${err.message}`]),
  });

  const isAtivacaoValid =
    Boolean(activeProfile) &&
    macs.every((m) => /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/.test(m.trim()));

  const handleProvision = () => {
    if (!activeProfile) return;
    setLogs(['⏳ Iniciando provisionamento na controladora UniFi...']);
    provisionMutation.mutate({
      profileId: activeProfile.id,
      variables: {
        CODIGO: codigo.trim(),
        UF: uf.toUpperCase().trim(),
        NOME: nomeLocal.toUpperCase().trim(),
      },
      customApName: isNomeManual ? nomeEditado.trim() : undefined,
      macs: macs.map((m) => m.trim()),
    });
  };

  // =========================================================================
  // ABA 2: SUPORTE / RMA & EXPANSÃO
  // =========================================================================
  const { data: controllerSites = [] } = trpc.unifi.listControllerSites.useQuery();
  const [supSiteId, setSupSiteId] = useState('zll6zc7d');
  const [supGroupId, setSupGroupId] = useState('');
  const [supMode, setSupMode] = useState<'replace' | 'add'>('replace');
  const [supOldMac, setSupOldMac] = useState('');
  const [supNewMac, setSupNewMac] = useState('');
  const [supNewName, setSupNewName] = useState('');
  const [supForgetOld, setSupForgetOld] = useState(true);

  const { data: siteGroups = [], isLoading: loadingGroups } = trpc.unifi.listSiteApGroups.useQuery(
    { siteId: supSiteId },
    { enabled: Boolean(supSiteId) && activeTab === 'suporte' }
  );

  const { data: siteDevices = [] } = trpc.unifi.listSiteDevices.useQuery(
    { siteId: supSiteId },
    { enabled: Boolean(supSiteId) && activeTab === 'suporte' }
  );

  const selectedGroup = useMemo(
    () => siteGroups.find((g: any) => g.id === supGroupId) || null,
    [siteGroups, supGroupId]
  );

  useEffect(() => {
    if (supMode === 'replace' && supOldMac) {
      const oldDev = siteDevices.find(
        (d: any) => (d.mac || '').toLowerCase() === supOldMac.toLowerCase()
      );
      if (oldDev?.name) setSupNewName(oldDev.name);
    }
  }, [supMode, supOldMac, siteDevices]);

  const supportMutation = trpc.unifi.updateExistingLocation.useMutation({
    onSuccess: (data) => setLogs(data.logs),
    onError: (err) => setLogs((prev) => [...prev, `❌ ERRO: ${err.message}`]),
  });

  const handleSupportExecute = () => {
    if (!supSiteId || !supGroupId || !supNewMac.trim()) return;
    setLogs(['⏳ Executando operação de suporte na controladora...']);
    supportMutation.mutate({
      siteId: supSiteId,
      groupId: supGroupId,
      mode: supMode,
      newMac: supNewMac.trim(),
      newName: supNewName.trim(),
      oldMac: supMode === 'replace' ? supOldMac.trim() : undefined,
      forgetOld: supMode === 'replace' ? supForgetOld : false,
    });
  };

  // =========================================================================
  // ABA 3: DIAGNÓSTICO GLOBAL POR MAC
  // =========================================================================
  const [scanInput, setScanInput] = useState('');
  const [scanMacTrigger, setScanMacTrigger] = useState('');

  const {
    data: scanResult,
    isFetching: scanning,
    error: scanError,
  } = trpc.unifi.scanDeviceByMac.useQuery(
    { mac: scanMacTrigger },
    { enabled: Boolean(scanMacTrigger), retry: false }
  );

  const handleScan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    setScanMacTrigger(scanInput.trim());
  };

  // =========================================================================
  // RENDER
  // =========================================================================
  return (
    <div className="p-6 space-y-6 w-full">
      {/* CABEÇALHO PADRÃO DO PORTAL */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Provisionamento UniFi
          </h1>
          <p className="text-sm text-muted-foreground">
            Automação de ativações, trocas/expansões (RMA) e diagnóstico global por MAC
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdminMaster && profiles.length === 0 && (
            <button
              type="button"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              {seedMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Carregar Padrão Bradesco
            </button>
          )}
          {isAdminMaster && (
            <button
              type="button"
              onClick={() => setShowModalRegras(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white transition-colors"
            >
              <Settings2 className="w-4 h-4" />
              Gerenciar Regras de Sites
            </button>
          )}
        </div>
      </div>

      {/* NAVEGAÇÃO POR ABAS */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: 'ativacao', label: 'Nova Ativação', icon: Wifi },
          { id: 'suporte', label: 'Suporte / RMA & Expansão', icon: ArrowRightLeft },
          { id: 'diagnostico', label: 'Busca Global por MAC', icon: Search },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id as ActiveTab);
                setLogs([]);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* CONTEÚDO: ABA 1 - NOVA ATIVAÇÃO                                     */}
      {/* =================================================================== */}
      {activeTab === 'ativacao' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* COLUNA ESQUERDA - FORMULÁRIO */}
          <div className="lg:col-span-7 space-y-5">
            {/* Seleção de Perfil de Site */}
            <div className="bg-card border border-border rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">
                1. Projeto / Regra do Site
              </h2>
              {loadingProfiles ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> Carregando perfis...
                </div>
              ) : profiles.length === 0 ? (
                <div className="text-sm text-amber-500 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
                  Nenhum perfil de site cadastrado ainda. {isAdminMaster ? 'Clique em "Carregar Padrão Bradesco" no topo direito.' : 'Solicite ao Admin Master o cadastro dos perfis.'}
                </div>
              ) : (
                <select
                  value={selectedProfileId}
                  onChange={(e) => {
                    setSelectedProfileId(Number(e.target.value));
                    setIsNomeManual(false);
                  }}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {profiles.map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.unifiSiteId})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Dados da Localidade */}
            {activeProfile && (
              <div className="bg-card border border-border rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">
                  2. Identificação da Localidade
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  {activeProfile.activeFields.includes('codigo') && (
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">
                        Código / Agência
                      </label>
                      <input
                        type="text"
                        value={codigo}
                        onChange={(e) => setCodigo(e.target.value)}
                        placeholder="1234"
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  )}
                  {activeProfile.activeFields.includes('uf') && (
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">
                        UF
                      </label>
                      <input
                        type="text"
                        maxLength={2}
                        value={uf}
                        onChange={(e) => setUf(e.target.value.toUpperCase())}
                        placeholder="SP"
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  )}
                  {activeProfile.activeFields.includes('nome') && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-muted-foreground mb-1">
                        Nome do Local
                      </label>
                      <input
                        type="text"
                        value={nomeLocal}
                        onChange={(e) => setNomeLocal(e.target.value)}
                        placeholder="CENTRO"
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-muted-foreground">
                      Nomenclatura Padrão do AP (Editável)
                    </label>
                    {isNomeManual && (
                      <button
                        type="button"
                        onClick={() => setIsNomeManual(false)}
                        className="text-xs text-blue-500 hover:underline"
                      >
                        Restaurar padrão
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={nomeEditado}
                    onChange={(e) => {
                      setIsNomeManual(true);
                      setNomeEditado(e.target.value);
                    }}
                    className="w-full h-10 rounded-lg border border-border bg-muted/40 px-3 text-sm font-mono font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}

            {/* Equipamentos / MACs */}
            {activeProfile && (
              <div className="bg-card border border-border rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">
                    3. Equipamentos (APs)
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleQtdApsChange(qtdAps - 1)}
                      className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-mono text-sm font-semibold w-6 text-center">{qtdAps}</span>
                    <button
                      type="button"
                      onClick={() => handleQtdApsChange(qtdAps + 1)}
                      className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {macs.map((mac, idx) => {
                    const suffix =
                      qtdAps > 1 && activeProfile.useSequentialSuffix
                        ? ` AP${String(idx + 1).padStart(2, '0')}`
                        : '';
                    return (
                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <span className="text-xs font-mono text-muted-foreground w-14">
                          AP {idx + 1}:
                        </span>
                        <input
                          type="text"
                          value={mac}
                          onChange={(e) => {
                            const next = [...macs];
                            next[idx] = e.target.value.toUpperCase();
                            setMacs(next);
                          }}
                          placeholder="AA:BB:CC:DD:EE:FF"
                          className="flex-1 h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <span className="text-xs font-mono text-muted-foreground truncate max-w-[200px]">
                          → {nomeEditado || 'AP'}{suffix}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* COLUNA DIREITA - PRÉVIA & CONSOLE */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-card border border-border rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-500" /> Prévia da Configuração
              </h2>

              {activeProfile ? (
                <div className="space-y-3 text-sm">
                  <div className="p-3 rounded-lg bg-muted/40 border border-border space-y-1">
                    <div className="text-xs text-muted-foreground">Site Destino</div>
                    <div className="font-medium text-foreground">
                      {activeProfile.name}{' '}
                      <span className="font-mono text-xs text-muted-foreground">
                        ({activeProfile.unifiSiteId})
                      </span>
                    </div>
                  </div>

                  {activeProfile.ssids.some((s: any) => s.scope === 'group') && (
                    <div className="p-3 rounded-lg bg-muted/40 border border-border space-y-1">
                      <div className="text-xs text-muted-foreground">AP Group</div>
                      <div className="font-mono font-medium text-foreground">
                        {applyVars(activeProfile.apGroupPattern || 'ag_{CODIGO}', vars)}{' '}
                        <span className="text-xs text-muted-foreground">({macs.length} MACs)</span>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground uppercase">
                      SSIDs que serão aplicados
                    </div>
                    {activeProfile.ssids.map((s: any) => (
                      <div
                        key={s.id}
                        className="p-3 rounded-lg bg-muted/40 border border-border flex items-start justify-between gap-2"
                      >
                        <div>
                          <div className="font-mono text-sm font-semibold text-foreground">
                            {applyVars(s.namePattern, vars)}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            VLAN: {s.networkName || s.networkconfId}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-500/10 text-blue-500">
                            {s.scope === 'global' ? (
                              <>
                                <Globe className="w-3 h-3" /> Global
                              </>
                            ) : (
                              'Por Grupo'
                            )}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/10 text-emerald-500">
                            <Shield className="w-3 h-3" />
                            {s.security === 'open' ? 'Aberta' : 'WPA2'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Selecione um perfil para visualizar.</p>
              )}

              <button
                type="button"
                disabled={!isAtivacaoValid || provisionMutation.isPending}
                onClick={handleProvision}
                className="w-full h-11 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {provisionMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Aplicando na Controladora...
                  </>
                ) : (
                  <>
                    <Wifi className="w-4 h-4" /> Aplicar na Controladora
                  </>
                )}
              </button>
            </div>

            {logs.length > 0 && (
              <div className="bg-card border border-border rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" /> Log de Execução
                </div>
                <div className="font-mono text-xs space-y-1 max-h-52 overflow-y-auto bg-muted/50 p-3 rounded-lg border border-border">
                  {logs.map((l, i) => (
                    <div key={i} className="text-foreground">
                      {l}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* CONTEÚDO: ABA 2 - SUPORTE / RMA & EXPANSÃO                          */}
      {/* =================================================================== */}
      {activeTab === 'suporte' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-card border border-border rounded-xl p-5 space-y-5">
            <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">
              Manutenção de Grupo Existente (Troca ou Adição de AP)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Site na Controladora
                </label>
                <select
                  value={supSiteId}
                  onChange={(e) => {
                    setSupSiteId(e.target.value);
                    setSupGroupId('');
                    setSupOldMac('');
                  }}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                >
                  {controllerSites.map((s: any) => (
                    <option key={s.name} value={s.name}>
                      {s.desc || s.name} ({s.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  AP Group (Localidade)
                </label>
                <select
                  value={supGroupId}
                  onChange={(e) => {
                    setSupGroupId(e.target.value);
                    setSupOldMac('');
                  }}
                  disabled={loadingGroups}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                >
                  <option value="">
                    {loadingGroups ? 'Carregando grupos...' : 'Selecione o grupo...'}
                  </option>
                  {siteGroups.map((g: any) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.device_macs.length} APs)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSupMode('replace')}
                className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border transition-colors ${
                  supMode === 'replace'
                    ? 'bg-blue-600/10 border-blue-500 text-blue-500'
                    : 'bg-background border-border text-muted-foreground'
                }`}
              >
                Trocar AP (RMA)
              </button>
              <button
                type="button"
                onClick={() => setSupMode('add')}
                className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium border transition-colors ${
                  supMode === 'add'
                    ? 'bg-blue-600/10 border-blue-500 text-blue-500'
                    : 'bg-background border-border text-muted-foreground'
                }`}
              >
                Adicionar AP (Expansão)
              </button>
            </div>

            {supMode === 'replace' && selectedGroup && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  AP Antigo a ser Substituído
                </label>
                <select
                  value={supOldMac}
                  onChange={(e) => setSupOldMac(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground"
                >
                  <option value="">Selecione o MAC antigo...</option>
                  {selectedGroup.device_macs.map((m: string) => {
                    const dev = siteDevices.find((d: any) => (d.mac || '').toLowerCase() === m);
                    return (
                      <option key={m} value={m}>
                        {m} {dev?.name ? `— ${dev.name}` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  MAC do Novo AP
                </label>
                <input
                  type="text"
                  value={supNewMac}
                  onChange={(e) => setSupNewMac(e.target.value.toUpperCase())}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Nome do Novo AP
                </label>
                <input
                  type="text"
                  value={supNewName}
                  onChange={(e) => setSupNewName(e.target.value)}
                  placeholder="1234_SP_CENTRO AP01"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground"
                />
              </div>
            </div>

            {supMode === 'replace' && (
              <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={supForgetOld}
                  onChange={(e) => setSupForgetOld(e.target.checked)}
                  className="rounded border-border"
                />
                <Trash2 className="w-4 h-4 text-red-500" />
                Remover (Forget) o AP antigo da controladora após a troca
              </label>
            )}

            <button
              type="button"
              disabled={!supGroupId || !supNewMac.trim() || supportMutation.isPending}
              onClick={handleSupportExecute}
              className="w-full h-11 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
            >
              {supportMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Processando...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" /> Executar {supMode === 'replace' ? 'Substituição' : 'Adição'}
                </>
              )}
            </button>
          </div>

          <div className="lg:col-span-5 bg-card border border-border rounded-xl p-5 space-y-3">
            <div className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" /> Console de Execução
            </div>
            <div className="font-mono text-xs space-y-1 min-h-[160px] max-h-72 overflow-y-auto bg-muted/50 p-3 rounded-lg border border-border">
              {logs.length === 0 ? (
                <span className="text-muted-foreground">Aguardando execução...</span>
              ) : (
                logs.map((l, i) => <div key={i}>{l}</div>)
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* CONTEÚDO: ABA 3 - BUSCA GLOBAL POR MAC                              */}
      {/* =================================================================== */}
      {activeTab === 'diagnostico' && (
        <div className="max-w-3xl space-y-5">
          <form
            onSubmit={handleScan}
            className="bg-card border border-border rounded-xl p-5 flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value.toUpperCase())}
              placeholder="Digite ou cole o MAC Address (ex: D8:B3:70:A6:33:E9)"
              className="flex-1 h-11 rounded-lg border border-border bg-background px-4 text-sm font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={!scanInput.trim() || scanning}
              className="h-11 px-6 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
            >
              {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Varrer Sites
            </button>
          </form>

          {scanError && (
            <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-500 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4" /> Erro ao consultar controladora: {scanError.message}
            </div>
          )}

          {scanResult && !scanResult.found && (
            <div className="p-5 rounded-xl border border-border bg-card text-sm text-muted-foreground">
              Equipamento não encontrado em nenhum dos <strong>{scanResult.scannedSites}</strong> sites varridos.
            </div>
          )}

          {scanResult?.found && scanResult.device && (
            <div className="bg-card border border-border rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                <div>
                  <h3 className="text-lg font-bold text-foreground">{scanResult.device.name}</h3>
                  <p className="text-xs font-mono text-muted-foreground">{scanResult.device.mac}</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                    scanResult.device.state === 1
                      ? 'bg-emerald-500/10 text-emerald-500'
                      : 'bg-amber-500/10 text-amber-500'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {scanResult.device.statusLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">Site</div>
                  <div className="font-semibold text-foreground">{scanResult.device.siteName}</div>
                  <div className="text-xs font-mono text-muted-foreground">{scanResult.device.siteId}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Modelo / Firmware</div>
                  <div className="font-medium text-foreground">{scanResult.device.model}</div>
                  <div className="text-xs font-mono text-muted-foreground">v{scanResult.device.version}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">IP Local / Público</div>
                  <div className="font-mono text-foreground">{scanResult.device.ip}</div>
                  <div className="font-mono text-xs text-muted-foreground">{scanResult.device.informIp}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Clientes Conectados</div>
                  <div className="font-semibold text-foreground">{scanResult.device.clients}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-xs text-muted-foreground mb-1">SSIDs Irradiados</div>
                  <div className="flex flex-wrap gap-1.5">
                    {scanResult.device.ssids.length > 0 ? (
                      scanResult.device.ssids.map((s: string) => (
                        <span
                          key={s}
                          className="px-2 py-0.5 rounded bg-muted text-foreground font-mono text-xs"
                        >
                          {s}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">Nenhum SSID ativo</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      <ModalRegrasSite
        open={showModalRegras}
        onClose={() => setShowModalRegras(false)}
        onSaved={() => refetchProfiles()}
      />
    </div>
  );
};

export default ConfiguracaoAP;
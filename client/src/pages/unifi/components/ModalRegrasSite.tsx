import React, { useState, useEffect } from 'react';
import { trpc } from '@/lib/trpc';
import {
  X,
  Plus,
  Trash2,
  Loader2,
  Save,
  Globe,
  Layers,
} from 'lucide-react';

interface SsidRuleForm {
  id: string;
  namePattern: string;
  scope: 'group' | 'global';
  security: 'wpapsk' | 'open';
  passphrasePattern?: string;
  networkconfId: string;
  networkName?: string;
}

interface ModalRegrasSiteProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export const ModalRegrasSite: React.FC<ModalRegrasSiteProps> = ({
  open,
  onClose,
  onSaved,
}) => {
  const { data: profiles = [], refetch: refetchProfiles } = trpc.unifi.listProfiles.useQuery(
    undefined,
    { enabled: open }
  );
  const { data: controllerSites = [] } = trpc.unifi.listControllerSites.useQuery(undefined, {
    enabled: open,
  });

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [unifiSiteId, setUnifiSiteId] = useState('');
  const [unifiSiteName, setUnifiSiteName] = useState('');
  const [activeFields, setActiveFields] = useState<string[]>(['codigo', 'uf', 'nome']);
  const [apNamePattern, setApNamePattern] = useState('{CODIGO}_{UF}_{NOME}');
  const [useSequentialSuffix, setUseSequentialSuffix] = useState(true);
  const [apGroupPattern, setApGroupPattern] = useState('ag_{CODIGO}');
  const [isDefault, setIsDefault] = useState(false);
  const [ssids, setSsids] = useState<SsidRuleForm[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data: networks = [] } = trpc.unifi.listSiteNetworks.useQuery(
    { siteId: unifiSiteId },
    { enabled: open && Boolean(unifiSiteId) }
  );

  const createMutation = trpc.unifi.createProfile.useMutation({
    onSuccess: (res) => {
      setFeedback(`✅ ${res.message}`);
      refetchProfiles();
      onSaved();
      resetForm();
    },
    onError: (err) => setFeedback(`❌ ${err.message}`),
  });

  const updateMutation = trpc.unifi.updateProfile.useMutation({
    onSuccess: (res) => {
      setFeedback(`✅ ${res.message}`);
      refetchProfiles();
      onSaved();
      resetForm();
    },
    onError: (err) => setFeedback(`❌ ${err.message}`),
  });

  const deleteMutation = trpc.unifi.deleteProfile.useMutation({
    onSuccess: () => {
      refetchProfiles();
      onSaved();
    },
  });

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setUnifiSiteId('');
    setUnifiSiteName('');
    setActiveFields(['codigo', 'uf', 'nome']);
    setApNamePattern('{CODIGO}_{UF}_{NOME}');
    setUseSequentialSuffix(true);
    setApGroupPattern('ag_{CODIGO}');
    setIsDefault(false);
    setSsids([]);
  };

  useEffect(() => {
    if (!open) {
      setFeedback(null);
    }
  }, [open]);

  if (!open) return null;

  const toggleField = (field: string) => {
    setActiveFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  const addSsid = () => {
    setSsids((prev) => [
      ...prev,
      {
        id: `ssid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        namePattern: '',
        scope: 'group',
        security: 'wpapsk',
        passphrasePattern: '',
        networkconfId: networks[0]?.id || '',
        networkName: networks[0]?.name || '',
      },
    ]);
  };

  const updateSsid = (id: string, patch: Partial<SsidRuleForm>) => {
    setSsids((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const removeSsid = (id: string) => {
    setSsids((prev) => prev.filter((s) => s.id !== id));
  };

  const handleEditProfile = (p: any) => {
    setEditingId(p.id);
    setName(p.name);
    setUnifiSiteId(p.unifiSiteId);
    setUnifiSiteName(p.unifiSiteName || '');
    setActiveFields(p.activeFields || ['codigo', 'uf', 'nome']);
    setApNamePattern(p.apNamePattern || '{CODIGO}_{UF}_{NOME}');
    setUseSequentialSuffix(Boolean(p.useSequentialSuffix));
    setApGroupPattern(p.apGroupPattern || 'ag_{CODIGO}');
    setIsDefault(Boolean(p.isDefault));
    setSsids(p.ssids || []);
    setFeedback(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const payload = {
      name: name.trim(),
      unifiSiteId: unifiSiteId.trim(),
      unifiSiteName: unifiSiteName.trim() || undefined,
      activeFields,
      apNamePattern: apNamePattern.trim(),
      useSequentialSuffix,
      apGroupPattern: apGroupPattern.trim() || 'ag_{CODIGO}',
      ssids,
      isDefault,
    };

    if (editingId) {
      updateMutation.mutate({ id: editingId, ...payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div>
            <h2 className="text-lg font-bold text-foreground">Gerenciar Regras de Sites (UniFi)</h2>
            <p className="text-xs text-muted-foreground">
              Configure perfis, máscaras de AP, escopo de grupos e SSIDs sem precisar reiniciar o container
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-muted text-muted-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Lista de perfis salvos */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                Perfis Cadastrados ({profiles.length})
              </h3>
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-blue-500 hover:underline font-medium"
              >
                + Novo Perfil
              </button>
            </div>

            <div className="space-y-2">
              {profiles.map((p: any) => (
                <div
                  key={p.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    editingId === p.id
                      ? 'border-blue-500 bg-blue-500/5'
                      : 'border-border bg-background hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleEditProfile(p)}
                      className="text-left flex-1"
                    >
                      <div className="text-sm font-semibold text-foreground">{p.name}</div>
                      <div className="text-xs font-mono text-muted-foreground">
                        {p.unifiSiteId} • {p.ssids?.length || 0} SSID(s)
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Remover o perfil "${p.name}"?`)) {
                          deleteMutation.mutate({ id: p.id });
                        }
                      }}
                      className="p-1.5 text-red-500 hover:bg-red-500/10 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {profiles.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhum perfil salvo ainda.</p>
              )}
            </div>
          </div>

          {/* Formulário de Criação/Edição */}
          <form onSubmit={handleSubmit} className="lg:col-span-8 space-y-5">
            {feedback && (
              <div className="p-3 rounded-lg text-sm border border-border bg-muted/40 text-foreground">
                {feedback}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Nome do Perfil
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Bradesco Principal"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Site na Controladora
                </label>
                <select
                  required
                  value={unifiSiteId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const found = controllerSites.find((s: any) => s.name === id);
                    setUnifiSiteId(id);
                    setUnifiSiteName(found?.desc || id);
                  }}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                >
                  <option value="">Selecione o site...</option>
                  {controllerSites.map((s: any) => (
                    <option key={s.name} value={s.name}>
                      {s.desc || s.name} ({s.name})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Máscara de Nome do AP
                </label>
                <input
                  required
                  value={apNamePattern}
                  onChange={(e) => setApNamePattern(e.target.value)}
                  placeholder="{CODIGO}_{UF}_{NOME}"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Máscara do AP Group
                </label>
                <input
                  value={apGroupPattern}
                  onChange={(e) => setApGroupPattern(e.target.value)}
                  placeholder="ag_{CODIGO}"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-foreground">
              <span className="font-medium text-muted-foreground">Campos ativos:</span>
              {[
                { key: 'codigo', label: 'Código / Agência' },
                { key: 'uf', label: 'UF' },
                { key: 'nome', label: 'Nome do Local' },
              ].map((f) => (
                <label key={f.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeFields.includes(f.key)}
                    onChange={() => toggleField(f.key)}
                  />
                  {f.label}
                </label>
              ))}
              <label className="inline-flex items-center gap-1.5 cursor-pointer ml-auto">
                <input
                  type="checkbox"
                  checked={useSequentialSuffix}
                  onChange={(e) => setUseSequentialSuffix(e.target.checked)}
                />
                Sufixo AP01/AP02
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                />
                Perfil Padrão
              </label>
            </div>

            {/* Construtor de SSIDs */}
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" /> SSIDs do Perfil
                </h4>
                <button
                  type="button"
                  onClick={addSsid}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar SSID
                </button>
              </div>

              {ssids.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-lg border border-border bg-muted/30 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                    <input
                      required
                      value={s.namePattern}
                      onChange={(e) => updateSsid(s.id, { namePattern: e.target.value })}
                      placeholder="Nome (ex: {CODIGO}_Bradesco)"
                      className="sm:col-span-5 h-9 rounded-lg border border-border bg-background px-3 text-xs font-mono text-foreground"
                    />
                    <select
                      value={s.scope}
                      onChange={(e) =>
                        updateSsid(s.id, { scope: e.target.value as 'group' | 'global' })
                      }
                      className="sm:col-span-3 h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                    >
                      <option value="group">Por Grupo (Local)</option>
                      <option value="global">Global (Todo o Site)</option>
                    </select>
                    <select
                      value={s.security}
                      onChange={(e) =>
                        updateSsid(s.id, { security: e.target.value as 'wpapsk' | 'open' })
                      }
                      className="sm:col-span-3 h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                    >
                      <option value="wpapsk">WPA2-PSK</option>
                      <option value="open">Aberta (Open)</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeSsid(s.id)}
                      className="sm:col-span-1 p-2 text-red-500 hover:bg-red-500/10 rounded justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {s.security === 'wpapsk' ? (
                      <input
                        required
                        value={s.passphrasePattern || ''}
                        onChange={(e) =>
                          updateSsid(s.id, { passphrasePattern: e.target.value })
                        }
                        placeholder="Senha fixa ou com {CODIGO}"
                        className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-mono text-foreground"
                      />
                    ) : (
                      <div className="h-9 flex items-center gap-1.5 text-xs text-emerald-500 px-2">
                        <Globe className="w-3.5 h-3.5" /> Rede aberta sem senha
                      </div>
                    )}

                    <select
                      required
                      value={s.networkconfId}
                      onChange={(e) => {
                        const netId = e.target.value;
                        const net = networks.find((n: any) => n.id === netId);
                        updateSsid(s.id, {
                          networkconfId: netId,
                          networkName: net ? `${net.name}${net.vlan ? ` (VLAN ${net.vlan})` : ''}` : netId,
                        });
                      }}
                      className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                    >
                      <option value="">Selecione a Rede / VLAN...</option>
                      {networks.map((n: any) => (
                        <option key={n.id} value={n.id}>
                          {n.name} {n.vlan ? `(VLAN ${n.vlan})` : '(Nativa)'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}

              {ssids.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Adicione ao menos 1 SSID para salvar este perfil.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm border border-border text-foreground hover:bg-muted"
              >
                Fechar
              </button>
              <button
                type="submit"
                disabled={isSaving || ssids.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {editingId ? 'Salvar Alterações' : 'Criar Perfil'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
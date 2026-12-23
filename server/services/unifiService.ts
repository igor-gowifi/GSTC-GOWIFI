import axios, { AxiosInstance } from 'axios';
import https from 'https';
import type { UnifiSiteProfile, UnifiSsidRule } from '../../drizzle/schema';

const UNIFI_BASE_URL = (process.env.UNIFI_BASE_URL || 'https://uos.gowifi.com.br:8443').replace(/\/$/, '');
const UNIFI_API_KEY = process.env.UNIFI_API_KEY || '';

// Ignora erro de certificado autoassinado se houver na controladora local
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

function createClient(accept: 'application/javascript' | 'application/json'): AxiosInstance {
  return axios.create({
    baseURL: UNIFI_BASE_URL,
    httpsAgent,
    headers: {
      'x-api-key': UNIFI_API_KEY,
      Accept: accept,
      'Content-Type': 'application/json',
    },
    timeout: 20000,
  });
}

const apiV1 = createClient('application/javascript');
const apiV2 = createClient('application/json');

function extractUnifiError(err: any): string {
  const status = err?.response?.status;
  const apiMsg =
    err?.response?.data?.meta?.msg ||
    err?.response?.data?.message ||
    (err?.response?.data ? JSON.stringify(err.response.data) : null) ||
    err?.message ||
    'Erro desconhecido';
  return status ? `UniFi HTTP ${status}: ${apiMsg}` : apiMsg;
}

export function normalizeMac(mac: string): string {
  const clean = mac.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
  if (clean.length !== 12) return mac.trim().toLowerCase();
  return clean.match(/.{1,2}/g)!.join(':');
}

export function applyVariables(pattern: string, vars: Record<string, string>): string {
  let result = pattern;
  for (const [key, value] of Object.entries(vars)) {
    const regex = new RegExp(`\\{${key}\\}`, 'gi');
    result = result.replace(regex, value);
  }
  return result.trim();
}

export const unifiService = {
  // =========================================================================
  // CONSULTAS DINÂMICAS NA CONTROLADORA
  // =========================================================================
  async listSites() {
    const { data } = await apiV1.get('/proxy/network/api/self/sites');
    return (data?.data || []) as Array<{
      _id: string;
      name: string;
      desc: string;
      device_count?: number;
    }>;
  },

  async listSiteNetworks(siteId: string) {
    const { data } = await apiV1.get(`/proxy/network/api/s/${siteId}/rest/networkconf`);
    return (data?.data || []).map((net: any) => ({
      id: net._id as string,
      name: net.name as string,
      purpose: net.purpose as string,
      vlan: net.vlan ?? null,
    }));
  },

  async listSiteApGroups(siteId: string) {
    const { data } = await apiV2.get(`/proxy/network/v2/api/site/${siteId}/apgroups`);
    const list = Array.isArray(data) ? data : data?.data || [];
    return list.map((g: any) => ({
      id: (g._id || g.id) as string,
      name: g.name as string,
      device_macs: (g.device_macs || []).map((m: string) => normalizeMac(m)),
      for_wlanconf: Boolean(g.for_wlanconf),
    }));
  },

  async listSiteDevices(siteId: string) {
    const { data } = await apiV1.get(`/proxy/network/api/s/${siteId}/stat/device`);
    return (data?.data || []) as Array<any>;
  },

  // =========================================================================
  // AÇÕES BÁSICAS DE DEVICE (Adotar, Renomear, Esquecer)
  // =========================================================================
  async adoptDevice(siteId: string, mac: string) {
    const normalized = normalizeMac(mac);
    const { data } = await apiV1.post(`/proxy/network/api/s/${siteId}/cmd/devmgr`, {
      cmd: 'adopt',
      mac: normalized,
    });
    return data;
  },

  async renameDevice(siteId: string, deviceId: string, name: string) {
    const { data } = await apiV1.put(`/proxy/network/api/s/${siteId}/rest/device/${deviceId}`, {
      name,
    });
    return data;
  },

  async forgetDevice(siteId: string, mac: string) {
    const normalized = normalizeMac(mac);
    const { data } = await apiV1.post(`/proxy/network/api/s/${siteId}/cmd/sitemgr`, {
      cmd: 'delete-device',
      macs: [normalized],
    });
    return data;
  },

  async moveDevice(originSiteName: string, targetSiteInternalId: string, mac: string) {
    const normalized = normalizeMac(mac);
    const { data } = await apiV1.post(`/proxy/network/api/s/${originSiteName}/cmd/sitemgr`, {
      cmd: 'move-device',
      mac: normalized,
      site: targetSiteInternalId, // _id UUID (ex: 9a4da68e-6d37-4c3e-bff9-0ea2348d2fa8)
    });
    return data;
  },

  async ensureDeviceInTargetSite(params: {
    mac: string;
    targetSiteId: string; // name curto (ex: zll6zc7d)
    targetSiteInternalId: string; // _id UUID interno
    logs: string[];
  }): Promise<{ ready: boolean; device: any | null; mac: string }> {
    const { targetSiteId, targetSiteInternalId, logs } = params;
    const mac = normalizeMac(params.mac);

    const scan = await this.scanDeviceByMac(mac);

    // Cenário A: Não encontrado em nenhum site
    if (!scan.found || !scan.device) {
      logs.push(`❌ [${mac}] Não encontrado em nenhum site da controladora. Realize o set-inform e tente novamente.`);
      return { ready: false, device: null, mac };
    }

    const found = scan.device;

    // Cenário D: Já adotado no próprio site destino
    if (found.siteId === targetSiteId && found.adopted) {
      const devices = await this.listSiteDevices(targetSiteId);
      const current = devices.find((d) => normalizeMac(d.mac || '') === mac) || null;
      logs.push(`ℹ️ [${mac}] Já estava adotado no site destino (${targetSiteId}).`);
      return { ready: true, device: current, mac };
    }

    // Cenário B: Pendente de adoção
    if (!found.adopted || found.state === 2) {
      try {
        logs.push(`⏳ [${mac}] Status "Pending Adoption" no site "${found.siteName}". Adotando em ${targetSiteId}...`);
        await this.adoptDevice(targetSiteId, mac);
      } catch (err: any) {
        logs.push(`❌ [${mac}] Falha ao adotar: ${extractUnifiError(err)}`);
        return { ready: false, device: null, mac };
      }
    } else if (found.siteId !== targetSiteId) {
      // Cenário C: Adotado em outro site -> Move usando o _id UUID do destino
      try {
        logs.push(`⏳ [${mac}] Adotado em "${found.siteName}" (${found.siteId}). Movendo para ${targetSiteId}...`);
        await this.moveDevice(found.siteId, targetSiteInternalId, mac);
      } catch (err: any) {
        logs.push(`❌ [${mac}] Falha ao mover de "${found.siteId}": ${extractUnifiError(err)}`);
        return { ready: false, device: null, mac };
      }
    }

    // Confirmação (polling até ~12s)
    for (let attempt = 1; attempt <= 6; attempt++) {
      await new Promise((r) => setTimeout(r, 2000));
      const devices = await this.listSiteDevices(targetSiteId);
      const updated = devices.find((d) => normalizeMac(d.mac || '') === mac);
      if (updated && updated.adopted) {
        logs.push(`✅ [${mac}] Confirmado no site destino (${targetSiteId}).`);
        return { ready: true, device: updated, mac };
      }
    }

    logs.push(`⚠️ [${mac}] Comando enviado, mas o AP ainda não confirmou adoção no site "${targetSiteId}".`);
    return { ready: false, device: null, mac };
  },

  // =========================================================================
  // MOTOR 1: NOVA ATIVAÇÃO (Multi-MAC independente + SSID desabilitado -> Grupo -> Habilita)
  // =========================================================================
  async provisionNewLocation(params: {
    profile: UnifiSiteProfile;
    variables: Record<string, string>;
    customApName?: string;
    macs: string[];
  }) {
    const { profile, variables, customApName, macs } = params;
    const siteId = profile.unifiSiteId;
    const logs: string[] = [];
    const normalizedMacs = macs.map(normalizeMac);

    const allSites = await this.listSites();
    const targetSite = allSites.find((s) => s.name === siteId);
    if (!targetSite) {
      throw new Error(`Site destino "${siteId}" não encontrado na controladora.`);
    }

    logs.push(`🚀 [1/5] Site selecionado: ${profile.name} (${siteId})`);
    logs.push(`🔍 [2/5] Analisando ${normalizedMacs.length} MAC(s) na controladora...`);

    const baseName = (customApName && customApName.trim()) || applyVariables(profile.apNamePattern, variables);
    const readyMacsInSite: string[] = [];
    const skippedMacs: string[] = [];

    for (let i = 0; i < normalizedMacs.length; i++) {
      const mac = normalizedMacs[i];
      const finalName =
        normalizedMacs.length > 1 && profile.useSequentialSuffix
          ? `${baseName} AP${String(i + 1).padStart(2, '0')}`
          : baseName;

      const result = await this.ensureDeviceInTargetSite({
        mac,
        targetSiteId: siteId,
        targetSiteInternalId: targetSite._id,
        logs,
      });

      if (result.ready && result.device?._id) {
        readyMacsInSite.push(mac);
        try {
          await this.renameDevice(siteId, result.device._id, finalName);
          logs.push(`🏷️ [${mac}] Renomeado para "${finalName}".`);
        } catch (err: any) {
          logs.push(`⚠️ [${mac}] Aviso ao renomear: ${extractUnifiError(err)}`);
        }
      } else {
        skippedMacs.push(mac);
      }
    }

    // Se NENHUM MAC ficou pronto no site destino, aborta antes de criar SSID/Grupo vazio
    if (readyMacsInSite.length === 0) {
      throw new Error(
        `Nenhum AP pôde ser preparado no site destino.\n${logs.join('\n')}`
      );
    }

    // [3/5] Criar/preparar SSIDs (os de escopo 'group' nascem DESABILITADOS)
    logs.push(`📡 [3/5] Criando/preparando SSIDs...`);
    const { data: wlanResp } = await apiV1.get(`/proxy/network/api/s/${siteId}/rest/wlanconf`);
    const existingWlans: any[] = wlanResp?.data || [];
    const allGroups = await this.listSiteApGroups(siteId);
    const allApsGroup = allGroups.find((g: any) => g.for_wlanconf || g.name.toLowerCase() === 'all aps');
    const createdOrFoundGroupSsids: Array<{ rule: UnifiSsidRule; ssidName: string; wlanId: string }> = [];

    for (const ssidRule of profile.ssids) {
      try {
        const ssidName = applyVariables(ssidRule.namePattern, variables);
        const alreadyExists = existingWlans.find((w) => w.name === ssidName);

        if (ssidRule.scope === 'global' && alreadyExists) {
          logs.push(`ℹ️ SSID Global "${ssidName}" já existe — reutilizado.`);
          continue;
        }

        const isGroupScoped = ssidRule.scope === 'group';
        const payload: Record<string, any> = {
          name: ssidName,
          enabled: isGroupScoped ? false : true,
          networkconf_id: ssidRule.networkconfId,
          ap_group_ids: allApsGroup ? [allApsGroup.id] : [],
          security: ssidRule.security,
        };

        if (ssidRule.security === 'wpapsk') {
          payload.wpa_mode = 'wpa2';
          payload.wpa_enc = 'ccmp';
          if (ssidRule.passphrasePattern) {
            payload.x_passphrase = applyVariables(ssidRule.passphrasePattern, variables);
          }
        }

        let wlanId = alreadyExists?._id;
        if (alreadyExists) {
          await apiV1.put(`/proxy/network/api/s/${siteId}/rest/wlanconf/${alreadyExists._id}`, payload);
          logs.push(`SSID "${ssidName}" atualizado (${isGroupScoped ? 'desabilitado temporariamente' : 'global'}).`);
        } else {
          const { data: createdWlan } = await apiV1.post(`/proxy/network/api/s/${siteId}/rest/wlanconf`, payload);
          wlanId = createdWlan?.data?.[0]?._id;
          logs.push(`SSID "${ssidName}" criado (${isGroupScoped ? 'desabilitado temporariamente' : 'global'}).`);
        }

        if (isGroupScoped && wlanId) {
          createdOrFoundGroupSsids.push({ rule: ssidRule, ssidName, wlanId });
        }
      } catch (err: any) {
        throw new Error(`Falha ao criar/preparar SSID "${ssidRule.namePattern}": ${extractUnifiError(err)}`);
      }
    }

    // [4/5] Criar/atualizar o AP Group APENAS com os MACs confirmados no site
    let targetGroupId: string | null = null;
    if (createdOrFoundGroupSsids.length > 0) {
      logs.push(`🧩 [4/5] Configurando AP Group com ${readyMacsInSite.length} AP(s) confirmado(s)...`);
      const groupName = applyVariables(profile.apGroupPattern || 'ag_{CODIGO}', variables);
      const existingGroups = await this.listSiteApGroups(siteId);
      const foundGroup = existingGroups.find((g: any) => g.name.toLowerCase() === groupName.toLowerCase());

      try {
        if (foundGroup) {
          const mergedMacs = Array.from(new Set([...foundGroup.device_macs, ...readyMacsInSite]));
          await apiV2.put(`/proxy/network/v2/api/site/${siteId}/apgroups/${foundGroup.id}`, {
            _id: foundGroup.id,
            name: foundGroup.name,
            device_macs: mergedMacs,
          });
          targetGroupId = foundGroup.id;
          logs.push(`AP Group "${groupName}" atualizado (${mergedMacs.length} MAC(s)).`);
        } else {
          const { data: created } = await apiV2.post(`/proxy/network/v2/api/site/${siteId}/apgroups`, {
            name: groupName,
            device_macs: readyMacsInSite,
          });
          targetGroupId = created?._id || created?.id || created?.data?.[0]?._id || null;
          logs.push(`AP Group "${groupName}" criado com ${readyMacsInSite.length} MAC(s).`);
        }
      } catch (err: any) {
        throw new Error(`Falha ao configurar AP Group: ${extractUnifiError(err)}`);
      }
    }

    // [5/5] Vincular SSIDs ao AP Group e HABILITAR
    if (targetGroupId) {
      logs.push(`🔓 [5/5] Vinculando SSIDs ao grupo e habilitando...`);
      for (const item of createdOrFoundGroupSsids) {
        try {
          await apiV1.put(`/proxy/network/api/s/${siteId}/rest/wlanconf/${item.wlanId}`, {
            ap_group_ids: [targetGroupId],
            enabled: true,
          });
          logs.push(`✅ SSID "${item.ssidName}" vinculado e HABILITADO.`);
        } catch (err: any) {
          throw new Error(`Falha ao habilitar SSID "${item.ssidName}": ${extractUnifiError(err)}`);
        }
      }
    }

    if (skippedMacs.length > 0) {
      logs.push(`⚠️ Provisionamento PARCIAL concluído. MAC(s) não incluído(s): ${skippedMacs.join(', ')}. Adicione depois em Suporte / RMA & Expansão.`);
    } else {
      logs.push('✅ Provisionamento 100% concluído!');
    }

    return { success: true, logs };
  },

  // =========================================================================
  // MOTOR 2: SUPORTE / RMA (Troca) & EXPANSÃO (Adição em Grupo Existente)
  // =========================================================================
  async updateExistingLocation(params: {
    siteId: string;
    groupId: string;
    mode: 'replace' | 'add';
    newMac: string;
    newName: string;
    oldMac?: string;
    forgetOld?: boolean;
  }) {
    const { siteId, groupId, mode, newMac, newName, oldMac, forgetOld } = params;
    const logs: string[] = [];
    const normalizedNew = normalizeMac(newMac);
    const normalizedOld = oldMac ? normalizeMac(oldMac) : null;

    const allSites = await this.listSites();
    const targetSite = allSites.find((s) => s.name === siteId);
    if (!targetSite) throw new Error(`Site destino "${siteId}" não encontrado.`);

    // 1. Resolve o novo AP (varredura global -> adotar ou mover -> confirmar no site)
    const result = await this.ensureDeviceInTargetSite({
      mac: normalizedNew,
      targetSiteId: siteId,
      targetSiteInternalId: targetSite._id,
      logs,
    });

    if (!result.ready || !result.device?._id) {
      throw new Error(`Operação abortada: ${logs[logs.length - 1]}`);
    }

    // 2. Renomear
    if (newName.trim()) {
      await this.renameDevice(siteId, result.device._id, newName.trim());
      logs.push(`🏷️ Novo AP ${normalizedNew} renomeado para "${newName.trim()}".`);
    }

    // 3. Atualizar AP Group (API v2)
    try {
      const groups = await this.listSiteApGroups(siteId);
      const group = groups.find((g: any) => g.id === groupId);
      if (!group) throw new Error('AP Group não encontrado neste site.');

      let nextMacs = [...group.device_macs];
      if (mode === 'replace' && normalizedOld) {
        nextMacs = nextMacs.filter((m) => m !== normalizedOld);
      }
      if (!nextMacs.includes(normalizedNew)) {
        nextMacs.push(normalizedNew);
      }

      await apiV2.put(`/proxy/network/v2/api/site/${siteId}/apgroups/${group.id}`, {
        _id: group.id,
        name: group.name,
        device_macs: nextMacs,
      });
      logs.push(
        mode === 'replace'
          ? `AP Group "${group.name}" atualizado: removido ${normalizedOld} e adicionado ${normalizedNew}.`
          : `AP Group "${group.name}" atualizado: adicionado ${normalizedNew}.`
      );
    } catch (err: any) {
      throw new Error(`Falha ao atualizar AP Group: ${extractUnifiError(err)}`);
    }

    // 4. Opcionalmente esquece o AP antigo na troca (RMA)
    if (mode === 'replace' && forgetOld && normalizedOld) {
      try {
        await this.forgetDevice(siteId, normalizedOld);
        logs.push(`🗑️ AP antigo ${normalizedOld} removido (forget) da controladora.`);
      } catch (err: any) {
        logs.push(`⚠️ Aviso ao remover AP antigo ${normalizedOld}: ${extractUnifiError(err)}`);
      }
    }

    logs.push('✅ Operação de suporte concluída com sucesso.');
    return { success: true, logs };
  },
  
  // =========================================================================
  // MOTOR 3: DIAGNÓSTICO GLOBAL (Varredura Multi-Site por MAC)
  // =========================================================================
  async scanDeviceByMac(mac: string) {
    const targetMac = normalizeMac(mac);
    const sites = await this.listSites();

    const results = await Promise.all(
      sites.map(async (site) => {
        try {
          const devices = await this.listSiteDevices(site.name);
          const found = devices.find((d) => normalizeMac(d.mac || '') === targetMac);
          if (!found) return null;

          const ssids = Array.from(
            new Set((found.vap_table || []).map((v: any) => v.essid).filter(Boolean))
          ) as string[];

          const stateMap: Record<number, string> = {
            0: 'Offline (Disconnected)',
            1: 'Online (Connected)',
            2: 'Pending Adoption',
            4: 'Upgrading',
            5: 'Provisioning',
          };

          return {
            siteId: site.name,
            siteName: site.desc || site.name,
            deviceId: found._id,
            mac: normalizeMac(found.mac),
            name: found.name || '(Sem nome)',
            model: found.model || found.hostname || 'UniFi AP',
            state: found.state,
            statusLabel: stateMap[found.state] || `Desconhecido (${found.state})`,
            adopted: Boolean(found.adopted),
            isolated: Boolean(found.isolated),
            ip: found.ip || '-',
            informIp: found.inform_ip || '-',
            version: found.version || '-',
            uptime: found.uptime || 0,
            clients: found.num_sta || 0,
            ssids,
          };
        } catch {
          return null;
        }
      })
    );

    const foundDevice = results.find((r) => r !== null) || null;
    return {
      found: Boolean(foundDevice),
      scannedSites: sites.length,
      device: foundDevice,
    };
  },
};
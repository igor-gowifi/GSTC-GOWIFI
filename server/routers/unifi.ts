import { callData } from '../dataClient';
import { z } from 'zod';
import { router, protectedProcedure, adminMasterProcedure } from '../_core/trpc';
import { unifiService } from '../services/unifiService';

const ssidRuleSchema = z.object({
  id: z.string(),
  namePattern: z.string().min(1, 'Nome do SSID é obrigatório'),
  scope: z.enum(['group', 'global']),
  security: z.enum(['wpapsk', 'open']),
  passphrasePattern: z.string().optional(),
  networkconfId: z.string().min(1, 'Selecione uma rede/VLAN'),
  networkName: z.string().optional(),
});

const profileInputSchema = z.object({
  name: z.string().min(2, 'Nome do perfil é obrigatório'),
  unifiSiteId: z.string().min(2, 'ID do site UniFi é obrigatório'),
  unifiSiteName: z.string().optional(),
  activeFields: z.array(z.string()).min(1, 'Selecione ao menos um campo de entrada'),
  apNamePattern: z.string().min(1, 'Máscara do AP é obrigatória'),
  useSequentialSuffix: z.boolean().default(true),
  apGroupPattern: z.string().default('ag_{CODIGO}'),
  ssids: z.array(ssidRuleSchema).min(1, 'Cadastre ao menos 1 SSID'),
  isDefault: z.boolean().default(false),
});

export type UnifiSsidRule = z.infer<typeof ssidRuleSchema>;
export type UnifiSiteProfile = z.infer<typeof profileInputSchema> & { id: number };

export const unifiRouter = router({
  // =========================================================================
  // 1. GESTÃO DE PERFIS DE SITE (PostgreSQL: tabela unifi_site_profiles)
  // =========================================================================
  listProfiles: protectedProcedure.query(async () => {
    return callData('profiles', []);
  }),

  createProfile: adminMasterProcedure
    .input(profileInputSchema)
    .mutation(async ({ input }) => {
      await callData('saveProfile', [input]);
      return { success: true, message: 'Perfil de site criado com sucesso!' };
    }),

  updateProfile: adminMasterProcedure
    .input(profileInputSchema.extend({ id: z.number() }))
    .mutation(async ({ input }) => {
      const { id, ...data } = input;
      await callData('saveProfile', [data, id]);
      return { success: true, message: 'Perfil de site atualizado com sucesso!' };
    }),

  deleteProfile: adminMasterProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await callData('deleteProfile', [input.id]);
      return { success: true, message: 'Perfil removido.' };
    }),

  seedDefaultProfile: adminMasterProcedure.mutation(async () => {
    const defaultProfile = {
      name: 'Bradesco - AG Varejo',
      unifiSiteId: 'zll6zc7d',
      unifiSiteName: 'Bradesco AG Varejo',
      activeFields: ['codigo', 'uf', 'nome'],
      apNamePattern: '{CODIGO}_{UF}_{NOME}',
      useSequentialSuffix: true,
      apGroupPattern: 'ag_{CODIGO}',
      isDefault: true,
      ssids: [
        {
          id: 'ssid-bradesco-principal',
          namePattern: '{CODIGO}_Bradesco',
          scope: 'group',
          security: 'wpapsk',
          passphrasePattern: '{CODIGO}_Bradesco',
          networkconfId: '6aa851b502688ed35cd98034',
          networkName: 'Nativa (Corporativa)',
        },
        {
          id: 'ssid-bradesco-gerencia',
          namePattern: '{CODIGO} Gerencia',
          scope: 'group',
          security: 'wpapsk',
          passphrasePattern: 'GerenciaBr@desc0',
          networkconfId: '6aa8526702688ed35cd980e7',
          networkName: 'Gerência (VLAN 100)',
        },
      ],
    };

    const created = await callData('seedProfile', [profileInputSchema.parse(defaultProfile)]);
    if (!created) return { success: false, message: 'Já existem perfis cadastrados no banco.' };
    return { success: true, message: 'Perfil padrão Bradesco AG Varejo criado!' };
  }),

  // =========================================================================
  // 2. CONSULTAS DINÂMICAS NA CONTROLADORA
  // =========================================================================
  listControllerSites: protectedProcedure.query(async () => {
    return await unifiService.listSites();
  }),

  listSiteNetworks: protectedProcedure
    .input(z.object({ siteId: z.string().min(1) }))
    .query(async ({ input }) => {
      return await unifiService.listSiteNetworks(input.siteId);
    }),

  listSiteApGroups: protectedProcedure
    .input(z.object({ siteId: z.string().min(1) }))
    .query(async ({ input }) => {
      return await unifiService.listSiteApGroups(input.siteId);
    }),

  listSiteDevices: protectedProcedure
    .input(z.object({ siteId: z.string().min(1) }))
    .query(async ({ input }) => {
      return await unifiService.listSiteDevices(input.siteId);
    }),

  // =========================================================================
  // 3. MOTORES OPERACIONAIS (Ativação, Suporte/RMA e Diagnóstico Global)
  // =========================================================================
  provisionNewLocation: protectedProcedure
    .input(
      z.object({
        profileId: z.number(),
        variables: z.record(z.string(), z.string()),
        customApName: z.string().optional(),
        macs: z.array(z.string().min(12)).min(1, 'Informe ao menos 1 MAC address'),
      })
    )
    .mutation(async ({ input }) => {
      const profile = await callData('profile', [input.profileId]);
      if (!profile) {
        throw new Error('Perfil de site não encontrado.');
      }

      return await unifiService.provisionNewLocation({
        profile,
        variables: input.variables,
        customApName: input.customApName,
        macs: input.macs,
      });
    }),

  updateExistingLocation: protectedProcedure
    .input(
      z.object({
        siteId: z.string().min(1),
        groupId: z.string().min(1),
        mode: z.enum(['replace', 'add']),
        newMac: z.string().min(12),
        newName: z.string().min(1),
        oldMac: z.string().optional(),
        forgetOld: z.boolean().optional(),
      })
    )
    .mutation(async ({ input }) => {
      return await unifiService.updateExistingLocation(input);
    }),

  scanDeviceByMac: protectedProcedure
    .input(z.object({ mac: z.string().min(12) }))
    .query(async ({ input }) => {
      return await unifiService.scanDeviceByMac(input.mac);
    }),
});
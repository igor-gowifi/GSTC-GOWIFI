import { callData } from '../dataClient';
import { getSolicitacaoCalendarDate, overdueCreationLimit } from '../../shared/solicitacaoFilters';
import { router, protectedProcedure, publicProcedure } from '../_core/trpc';
import type { Request } from 'express';
import { TRPCError } from '@trpc/server';
import { z } from "zod";
import { logAuditEvent } from "../auditHelper";
import { buildFullAddress } from "../geocodingHelper";
import { geocodeAddressWithRetry } from "../geocodingWithRetry";
import {
  assertSolicitacaoFilterAccess, getSolicitacaoEmpresaParceira, listSolicitacoesByFilters,
  listSolicitacaoStatuses, solicitacaoFilterInput,
} from "../solicitacaoQueries";
import { authRequest, type Account } from '../authClient';

const assigneeInput = z.union([z.literal('me'), z.uuid()]).nullable();
const schedulerInput = z.uuid().nullable();
const schedulingNames = new Map([
  ['vinicius.bevilaqua@gowifi.com.br', 'Vinicius Bevilaqua'],
  ['okidathe.cocamaro@gowifi.com.br', 'Okidathe Cocamaro'],
]);
const previousSchedulingNames = new Map([
  ['Vinicius Bevilacqua', 'Vinicius Bevilaqua'],
  ['Okidathe', 'Okidathe Cocamaro'],
]);
const responsibilityColumns = [
  'solic_criado_por_nome',
  'solic_atribuido_a',
  'solic_atribuido_a_nome',
] as const;
const schedulingColumns = ['solic_agendamento_responsavel_id', 'solic_agendamento_responsavel_nome'] as const;
const assignmentUnavailableMessage = 'A atribuição ficará disponível após a atualização do banco de dados.';

function isMissingColumn(error: unknown, columns: readonly string[]) {
  if (!(error instanceof Error) || !('code' in error)) return false;
  return error.code === '42703' && columns.some(column => error.message.includes(column));
}

type ResponsibilityColumns = {
  solic_criado_por?: string | null;
  solic_criado_por_nome?: string | null;
  solic_atribuido_a?: string | null;
  solic_atribuido_a_nome?: string | null;
  solic_agendamento_responsavel_id?: string | null;
  solic_agendamento_responsavel_nome?: string | null;
};

function withResponsibility<T extends ResponsibilityColumns>(row: T) {
  const schedulerName = row.solic_agendamento_responsavel_id && row.solic_agendamento_responsavel_nome;
  return {
    ...row,
    creatorName: row.solic_criado_por_nome || row.solic_criado_por || null,
    assigneeId: row.solic_atribuido_a || null,
    assigneeName: row.solic_atribuido_a ? row.solic_atribuido_a_nome || null : null,
    schedulerId: row.solic_agendamento_responsavel_id || null,
    schedulerName: schedulerName ? previousSchedulingNames.get(schedulerName) ?? schedulerName : null,
  };
}

function isSchedulingUser(user: Account) {
  return schedulingNames.has(user.email.trim().toLowerCase());
}

function getSchedulingName(user: Account) {
  return schedulingNames.get(user.email.trim().toLowerCase()) ?? user.name;
}

function requireSchedulingEditor(role: string) {
  if (!role || role === 'analista') {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'O perfil Analista pode apenas visualizar o responsável pelo agendamento.',
    });
  }
}

async function getAssignmentUser(req: Request, id: string) {
  const users = await authRequest<Account[]>('directory', req);
  const user = users.find(account => account.id === id);
  if (!user) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Este usuário não está disponível para atribuição.' });
  return user;
}

async function resolveAssignee(req: Request, assignee: z.infer<typeof assigneeInput>, currentUserId: string) {
  const user = assignee === null ? null : await getAssignmentUser(req, assignee === 'me' ? currentUserId : assignee);
  return { solic_atribuido_a: user?.id ?? null, solic_atribuido_a_nome: user?.name ?? null };
}

async function resolveScheduler(req: Request, schedulerId: string | null) {
  const user = schedulerId === null ? null : await getAssignmentUser(req, schedulerId);
  if (user && !isSchedulingUser(user)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Usuário indisponível para agendamento.' });
  }
  return {
    solic_agendamento_responsavel_id: user?.id ?? null,
    solic_agendamento_responsavel_nome: user ? getSchedulingName(user) : null,
  };
}

async function areAssignmentColumnsAvailable(columns: readonly string[]) {
  try {
    await callData('checkColumns', [[...columns]]);
    return true;
  } catch (error) {
    if (isMissingColumn(error, columns)) return false;
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Não foi possível consultar a disponibilidade da atribuição.',
      cause: error,
    });
  }
}

// The local auth.users table contains only UUIDs for foreign keys.
// The caller has already validated each ID against the authentication service.
async function saveResponsibility(
  row: Record<string, string | null | undefined>,
  id: string,
  columns: readonly string[],
) {
  try {
    return await callData('assign', [id, row]);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'NOT_FOUND') {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'OS não encontrada.' });
    }
    if (isMissingColumn(error, columns)) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: assignmentUnavailableMessage });
    }
    throw error;
  }
}

async function listAssignmentUsers(req: Request, scheduling = false) {
  const users = await authRequest<Account[]>('directory', req);
  return users.filter(user => !scheduling || isSchedulingUser(user))
    .map(user => ({ id: user.id, name: scheduling ? getSchedulingName(user) : user.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export const solicitacoesRouter = router({
  myOverdue: protectedProcedure.query(({ ctx }) => callData('overdueOrders', [ctx.user.openId])),
  assignmentAvailable: protectedProcedure.query(() => areAssignmentColumnsAvailable(responsibilityColumns)),
  schedulingAssignmentAvailable: protectedProcedure.query(() => areAssignmentColumnsAvailable(schedulingColumns)),
  assignees: protectedProcedure.query(({ ctx }) => listAssignmentUsers(ctx.req)),
  schedulingAssignees: protectedProcedure.query(({ ctx }) => {
    requireSchedulingEditor(ctx.user.role);
    return listAssignmentUsers(ctx.req, true);
  }),

  assign: protectedProcedure
    .input(z.object({ id: z.string(), assigneeId: assigneeInput }))
    .mutation(async ({ ctx, input }) => {
      const assignment = await resolveAssignee(ctx.req, input.assigneeId, ctx.user.openId);
      const data = await saveResponsibility(
        { ...assignment, solic_atualizado_por: ctx.user.email }, input.id, responsibilityColumns,
      );

      await logAuditEvent({
        usuario: ctx.user.email || 'unknown',
        usuarioNome: ctx.user.name,
        acao: 'update',
        descricao: assignment.solic_atribuido_a_nome
          ? `OS atribuída a ${assignment.solic_atribuido_a_nome}`
          : 'Atribuição da OS removida',
        tipoDocumento: 'solicitacao',
        idDocumento: input.id,
        dadosDepois: assignment,
      });

      return withResponsibility(data);
    }),

  assignScheduler: protectedProcedure
    .input(z.object({ id: z.string(), schedulerId: schedulerInput }))
    .mutation(async ({ ctx, input }) => {
      requireSchedulingEditor(ctx.user.role);
      const assignment = await resolveScheduler(ctx.req, input.schedulerId);
      const data = await saveResponsibility(
        { ...assignment, solic_atualizado_por: ctx.user.email }, input.id, schedulingColumns,
      );

      await logAuditEvent({
        usuario: ctx.user.email || 'unknown',
        usuarioNome: ctx.user.name,
        acao: 'update',
        descricao: assignment.solic_agendamento_responsavel_nome
          ? `Agendamento da OS atribuído a ${assignment.solic_agendamento_responsavel_nome}`
          : 'Responsável pelo agendamento da OS removido',
        tipoDocumento: 'solicitacao',
        idDocumento: input.id,
        dadosDepois: assignment,
      });

      return withResponsibility(data);
    }),

  create: protectedProcedure
    .input(
      z.object({
        nomeAtividade: z.string(),
        grupoProjeto: z.string().optional(),
        servico: z.string().optional(),
        operadora: z.string().optional(),
        freshdeskTicket: z.string().optional(),
        contatoLocal: z.string().trim().min(1, 'Informe o Contato Local.'),
        cep: z.string().optional(),
        rua: z.string().optional(),
        numero: z.string().optional(),
        complemento: z.string().optional(),
        bairro: z.string().optional(),
        cidade: z.string().optional(),
        uf: z.string().optional(),
        dataAtividade: z.string().nullable().optional(),
        horaAtividade: z.string().nullable().optional(),
        status: z.string().optional(),
        observacoes: z.string().optional(),
        tecnicoId: z.string().nullable().optional(),
        schedulerId: schedulerInput.optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.schedulerId) requireSchedulingEditor(ctx.user.role);

      try {
        const creatorName = ctx.user.name || ctx.user.email;
        const scheduling = input.schedulerId ? await resolveScheduler(ctx.req, input.schedulerId) : {};
        console.log('[tRPC] solicitacoes.create called with:', { nomeAtividade: input.nomeAtividade, cidade: input.cidade, usuario: ctx.user?.email });
        console.log('[tRPC] Address fields:', { rua: input.rua, numero: input.numero, cidade: input.cidade, uf: input.uf });
        
        // Geocode the address
        let latitude: string | null = null;
        let longitude: string | null = null;

        if (input.rua && input.numero && input.cidade && input.uf) {
          const address = buildFullAddress(
            input.rua,
            input.numero,
            input.complemento,
            input.bairro,
            input.cidade,
            input.uf,
            input.cep
          );
          console.log('[tRPC] Geocoding address:', address);
          
          const coords = await geocodeAddressWithRetry(address);
          if (coords) {
            latitude = coords.lat;
            longitude = coords.lon;
          }
        }

        // Build full address
        let fullAddress: string | null = null;
        if (input.rua && input.numero) {
          fullAddress = buildFullAddress(
            input.rua,
            input.numero,
            input.complemento,
            input.bairro,
            input.cidade,
            input.uf,
            input.cep
          );
        }

        // Fetch technician data if provided
        let tecnicoNome: string | null = null;
        let tecnicoTelefone: string | null = null;
        let tecnicoCpf: string | null = null;
        let empresaParceira: string | null = null;
        
        if (input.tecnicoId) {
          const tecnicoData = await callData('technicianContact', [input.tecnicoId]);
          if (tecnicoData) {
            tecnicoNome = tecnicoData.tec_nome || null;
            tecnicoTelefone = tecnicoData.tec_telefone || null;
            tecnicoCpf = tecnicoData.tec_cpf || null;
            empresaParceira = tecnicoData.tec_empresa_parceira || null;
          }
        }

        // Create solicitacao in PostgreSQL
        const row = {
          ...scheduling,
          solic_nome: input.nomeAtividade,
          solic_projeto: input.grupoProjeto ?? null,
          solic_servico: input.servico ?? null,
          solic_operadora: input.operadora ?? null,
          solic_freshdesk: input.freshdeskTicket ?? null,
          solic_contato_local: input.contatoLocal,
          solic_cep: input.cep ?? null,
          solic_rua: input.rua ?? null,
          solic_numero: input.numero ?? null,
          solic_complemento: input.complemento ?? null,
          solic_bairro: input.bairro ?? null,
          solic_cidade: input.cidade ?? null,
          solic_uf: input.uf ?? null,
          solic_data_atividade: input.dataAtividade || null,
          solic_hora_atividade: input.horaAtividade || null,
          solic_status: input.status || 'Pendente',
          solic_observacoes: input.observacoes ?? null,
          solic_tecnico_id: input.tecnicoId || null,
          solic_data_criacao: getSolicitacaoCalendarDate(),
          solic_criado_por: ctx.user.email,
          solic_atualizado_por: ctx.user.email,
          solic_endereco: fullAddress,
          solic_latitude: latitude,
          solic_longitude: longitude,
          solic_tecnico_nome: tecnicoNome,
          solic_tecnico_telefone: tecnicoTelefone,
          solic_tecnico_cpf: tecnicoCpf,
          solic_empresa_parceira: empresaParceira,
        };
        const novaSolicitacao = await callData('createOrder', [{
          ...row,
          solic_criado_por_nome: creatorName,
          solic_atribuido_a: ctx.user.openId,
          solic_atribuido_a_nome: creatorName,
        }]);
        const osId = novaSolicitacao.id;

        // Integração Automática com Freshdesk
        if (input.freshdeskTicket && osId) {
          const freshdeskTicketId = input.freshdeskTicket.replace('#', '').trim();
          const FRESHDESK_DOMAIN = (process.env.FRESHDESK_DOMAIN || 'gowifiassist.freshdesk.com')
           .trim()
           .replace(/\/+$/, '');
          const FRESHDESK_API_KEY = process.env.FRESHDESK_API_KEY;

          if (FRESHDESK_API_KEY) {
            const authHeader = `Basic ${Buffer.from(`${FRESHDESK_API_KEY}:X`).toString('base64')}`;
            const linkOS = `https://gestaocampo-gowifi.sytes.net:8088/detalhes/${osId}`;
            const usuarioCriador = ctx.user?.email || 'Sistema';
            const enderecoExibicao = fullAddress || 'Endereço não informado';

            try {
              console.log(`[Freshdesk Integration] Atualizando ticket #${freshdeskTicketId}...`);

              // 1️⃣ Atualiza status (9001), tipo de atendimento (Campo) e ID da OS no ticket
              const updateTicketRes = await fetch(`${FRESHDESK_DOMAIN}/api/v2/tickets/${freshdeskTicketId}`, {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': authHeader,
                },
                body: JSON.stringify({
                  status: 9001,
                  custom_fields: {
                    cf_tipo_de_atendimento: 'Campo',
                    cf_os_solicitacao_tecnico: Number(osId),
                  },
                }),
              });

              if (!updateTicketRes.ok) {
                const errText = await updateTicketRes.text();
                console.error(`[Freshdesk Integration] Erro ao atualizar ticket #${freshdeskTicketId}:`, errText);
              }

              // 2️⃣ Adiciona nota privada com o criador, link e endereço da OS
              const noteContent = `
                <p><b>OS de solicitação de técnico criada por:</b> ${usuarioCriador}</p>
                <p><b>URL OS:</b> <a href="${linkOS}" target="_blank">${linkOS}</a></p>
                <p><b>Endereço:</b> ${enderecoExibicao}</p>
              `.trim();

              const createNoteRes = await fetch(`${FRESHDESK_DOMAIN}/api/v2/tickets/${freshdeskTicketId}/notes`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': authHeader,
                },
                body: JSON.stringify({
                  body: noteContent,
                  private: true,
                }),
              });

              if (!createNoteRes.ok) {
                const errText = await createNoteRes.text();
                console.error(`[Freshdesk Integration] Erro ao criar nota no ticket #${freshdeskTicketId}:`, errText);
              } else {
                console.log(`[Freshdesk Integration] Ticket #${freshdeskTicketId} e nota privada atualizados com sucesso.`);
              }

            } catch (fdError) {
              console.error('[Freshdesk Integration] Falha ao comunicar com a API do Freshdesk:', fdError);
            }
          } else {
            console.warn('[Freshdesk Integration] FRESHDESK_API_KEY não definida nas variáveis de ambiente.');
          }
        }

        // Log to audit
        await logAuditEvent({
          usuario: ctx.user?.email || 'unknown',
          usuarioNome: ctx.user?.name,
          acao: 'create',
          descricao: `Solicitação criada: ${input.nomeAtividade}`,
          tipoDocumento: 'solicitacao',
          idDocumento: String(osId),
          dadosDepois: novaSolicitacao,
        });

        return withResponsibility(novaSolicitacao);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'OVERDUE_LIMIT') {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: `Você tem ${overdueCreationLimit} ou mais OS atrasadas. Reduza para no máximo ${overdueCreationLimit - 1} antes de criar outra.`,
          });
        }
        if (isMissingColumn(error, [...responsibilityColumns, ...schedulingColumns])) {
          throw new TRPCError({ code: 'PRECONDITION_FAILED', message: assignmentUnavailableMessage });
        }
        console.error('Error in solicitacoes.create:', error);
        throw error;
      }
    }),

  list: protectedProcedure.query(async () => {
    const data = await callData('listOrders', []);
    return data.map(sol => ({
      ...withResponsibility(sol),
      solic_tecnico_nome: sol.tecnicos?.tec_nome || '',
      solic_tecnico_cpf: sol.tecnicos?.tec_cpf || '',
      solic_tecnico_telefone: sol.tecnicos?.tec_telefone || '',
      solic_tecnico_empresa: sol.tecnicos?.tec_empresa_parceira || sol.solic_empresa_parceira || '',
      solic_empresa_parceira: getSolicitacaoEmpresaParceira(sol),
    }));
  }),

  statusOptions: protectedProcedure.query(() => listSolicitacaoStatuses()),

  filter: protectedProcedure
    .input(solicitacaoFilterInput)
    .query(async ({ input, ctx }) => {
      assertSolicitacaoFilterAccess(input, ctx.user.role);
      const filtered = await listSolicitacoesByFilters(input);
      return filtered.map(row => withResponsibility(row));
    }),

  getById: protectedProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input }) => {
      const row = await callData('order', [input.id]);
      if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'OS não encontrada.' });
      return withResponsibility(row);
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        nomeAtividade: z.string().optional(),
        grupoProjeto: z.string().optional(),
        servico: z.string().optional(),
        operadora: z.string().optional(),
        freshdeskTicket: z.string().optional(),
        contatoLocal: z.string().nullable().optional(),
        cep: z.string().optional(),
        rua: z.string().optional(),
        numero: z.string().optional(),
        complemento: z.string().nullable().optional(),
        bairro: z.string().optional(),
        cidade: z.string().optional(),
        uf: z.string().optional(),
        dataAtividade: z.string().nullable().optional(),
        horaAtividade: z.string().nullable().optional(),
        dataConclusao: z.string().optional(),
        horarioChegada: z.string().optional(),
        horarioLiberacao: z.string().optional(),
        horarioTermino: z.string().optional(),
        totalHoras: z.string().optional(),
        status: z.string().optional(),
        observacoes: z.string().optional(),
        faturamento: z.string().optional(),
        tecnicoId: z.string().nullable().optional(),
        tecnicoEscolhido: z.object({
          id: z.string(),
          nome: z.string(),
          telefone: z.string().optional(),
          cpf: z.string().optional(),
        }).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const { id, ...updateData } = input;

        const updatePayload: any = {};
        if (updateData.nomeAtividade !== undefined) updatePayload.solic_nome = updateData.nomeAtividade;
        if (updateData.grupoProjeto !== undefined) updatePayload.solic_projeto = updateData.grupoProjeto;
        if (updateData.servico !== undefined) updatePayload.solic_servico = updateData.servico;
        if (updateData.operadora !== undefined) updatePayload.solic_operadora = updateData.operadora;
        if (updateData.freshdeskTicket !== undefined) updatePayload.solic_freshdesk = updateData.freshdeskTicket;
        if (updateData.contatoLocal !== undefined) updatePayload.solic_contato_local = updateData.contatoLocal;
        if (updateData.cep !== undefined) updatePayload.solic_cep = updateData.cep;
        if (updateData.rua !== undefined) updatePayload.solic_rua = updateData.rua;
        if (updateData.numero !== undefined) updatePayload.solic_numero = updateData.numero;
        if (updateData.complemento !== undefined) updatePayload.solic_complemento = updateData.complemento;
        if (updateData.bairro !== undefined) updatePayload.solic_bairro = updateData.bairro;
        if (updateData.cidade !== undefined) updatePayload.solic_cidade = updateData.cidade;
        if (updateData.uf !== undefined) updatePayload.solic_uf = updateData.uf;
        if (updateData.dataAtividade !== undefined) updatePayload.solic_data_atividade = updateData.dataAtividade;
        if (updateData.horaAtividade !== undefined) updatePayload.solic_hora_atividade = updateData.horaAtividade || null;
        if (updateData.dataConclusao !== undefined) updatePayload.solic_data_conclusao = updateData.dataConclusao || null;
        if (updateData.horarioChegada !== undefined) updatePayload.solic_horario_chegada = updateData.horarioChegada || null;
        if (updateData.horarioLiberacao !== undefined) updatePayload.solic_horario_liberacao = updateData.horarioLiberacao || null;
        if (updateData.horarioTermino !== undefined) updatePayload.solic_horario_termino = updateData.horarioTermino || null;
        if (updateData.totalHoras !== undefined) updatePayload.solic_total_horas = updateData.totalHoras;
        if (updateData.status !== undefined) updatePayload.solic_status = updateData.status;
        if (updateData.observacoes !== undefined) updatePayload.solic_observacoes = updateData.observacoes;
        if (updateData.faturamento !== undefined) updatePayload.solic_faturamento = updateData.faturamento;
        if (updateData.tecnicoId !== undefined) updatePayload.solic_tecnico_id = updateData.tecnicoId || null;
        if (updateData.tecnicoEscolhido !== undefined) updatePayload.solic_tecnico_id = updateData.tecnicoEscolhido.id || null;

        updatePayload.solic_atualizado_por = ctx.user?.email;
        
        console.log('[tRPC] UPDATE input data:', { rua: updateData.rua, numero: updateData.numero, cep: updateData.cep, cidade: updateData.cidade, uf: updateData.uf });
        const addressFieldsChanged = updateData.rua !== undefined || updateData.numero !== undefined || 
                                     updateData.complemento !== undefined || updateData.bairro !== undefined || 
                                     updateData.cidade !== undefined || updateData.uf !== undefined || updateData.cep !== undefined;
        console.log('[tRPC] addressFieldsChanged:', addressFieldsChanged);
        
        if (addressFieldsChanged) {
          console.log('[tRPC] Address fields changed, recalculating...');
          const currentData = await callData('orderAddress', [id]);
          if (currentData) {
            const rua = updateData.rua !== undefined ? updateData.rua : currentData.solic_rua;
            const numero = updateData.numero !== undefined ? updateData.numero : currentData.solic_numero;
            const complemento = updateData.complemento !== undefined ? updateData.complemento : currentData.solic_complemento;
            const bairro = updateData.bairro !== undefined ? updateData.bairro : currentData.solic_bairro;
            const cidade = updateData.cidade !== undefined ? updateData.cidade : currentData.solic_cidade;
            const uf = updateData.uf !== undefined ? updateData.uf : currentData.solic_uf;
            const cep = updateData.cep !== undefined ? updateData.cep : currentData.solic_cep;
            
            const fullAddress = buildFullAddress(rua, numero, complemento, bairro, cidade, uf, cep);
            console.log('[tRPC] Full address built:', fullAddress);
            updatePayload.solic_endereco = fullAddress;
            
            console.log('[tRPC] Checking geocoding conditions - rua:', rua, 'numero:', numero, 'cidade:', cidade, 'uf:', uf);
            if (rua && numero && cidade && uf) {
              console.log('[tRPC] Starting geocoding...');
              const address = buildFullAddress(rua, numero, complemento, bairro, cidade, uf, cep);
              const coords = await geocodeAddressWithRetry(address);
              if (coords) {
                console.log('[tRPC] Setting coordinates - lat:', coords.lat, 'lon:', coords.lon);
                updatePayload.solic_latitude = coords.lat;
                updatePayload.solic_longitude = coords.lon;
              }
            }
          }
        }
        
        const tecnicoChanged = updateData.tecnicoId !== undefined || updateData.tecnicoEscolhido !== undefined;
        if (tecnicoChanged) {
          const tecnicoId = updateData.tecnicoEscolhido?.id || updateData.tecnicoId;
          
          if (tecnicoId) {
            const tecnicoData = await callData('technicianContact', [tecnicoId]);
            if (tecnicoData) {
              updatePayload.solic_tecnico_nome = tecnicoData.tec_nome || null;
              updatePayload.solic_tecnico_telefone = tecnicoData.tec_telefone || null;
              updatePayload.solic_tecnico_cpf = tecnicoData.tec_cpf || null;
              updatePayload.solic_empresa_parceira = tecnicoData.tec_empresa_parceira || null;
            }
          } else {
            updatePayload.solic_tecnico_nome = null;
            updatePayload.solic_tecnico_telefone = null;
            updatePayload.solic_tecnico_cpf = null;
            updatePayload.solic_empresa_parceira = null;
          }
        }

        const data = await callData('updateOrder', [id, updatePayload]);

        await logAuditEvent({
          usuario: ctx.user?.email || 'unknown',
          usuarioNome: ctx.user?.name,
          acao: 'update',
          descricao: `Solicitação atualizada: ${updateData.nomeAtividade || 'ID: ' + id}`,
          tipoDocumento: 'solicitacao',
          idDocumento: id,
          dadosDepois: data?.[0],
        });

        return data?.[0];
      } catch (error) {
        console.error('Error in solicitacoes.update:', error);
        throw error;
      }
    }),

  findNearestTecnicos: publicProcedure
    .input(
      z.object({
        latitude: z.number(),
        longitude: z.number(),
        limit: z.number().optional().default(10),
        sortBy: z.enum(['distance', 'rating']).optional().default('distance'),
      })
    )
    .query(async ({ input }) => {
      try {
        const { findNearestTecnicos } = await import('../db');
        const tecnicos = await findNearestTecnicos(input.latitude, input.longitude, input.limit, input.sortBy);
        return tecnicos;
      } catch (error) {
        console.error('[tRPC] Error finding nearest technicians:', error);
        throw error;
      }
    }),

  sendToFreshdesk: protectedProcedure
    .input(
      z.object({
        ticketId: z.number(),
        data: z.string(),
        hora: z.string(),
        tecnicoNome: z.string(),
        tecnicoCpf: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const { responderTicketFreshdesk, formatarTextoLiberacaoFreshdesk } = await import('../freshdesk');
        
        const mensagem = formatarTextoLiberacaoFreshdesk(
          input.data,
          input.hora,
          input.tecnicoNome,
          input.tecnicoCpf
        );
        
        const resultado = await responderTicketFreshdesk(input.ticketId, mensagem);
        
        await logAuditEvent({
          usuario: ctx.user?.email || 'unknown',
          usuarioNome: ctx.user?.name,
          tipoDocumento: 'solicitacao',
          idDocumento: String(input.ticketId),
          acao: 'update',
          descricao: `Resposta enviada ao ticket #${input.ticketId} com dados do técnico ${input.tecnicoNome}`,
        });
        
        return resultado;
      } catch (error) {
        console.error('[tRPC] Error sending to Freshdesk:', error);
        throw error;
      }
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input, ctx }) => {
      try {
        const data = await callData('deactivateOrder', [input.id]);

        await logAuditEvent({
          usuario: ctx.user?.email || 'unknown',
          usuarioNome: ctx.user?.name,
          acao: 'delete',
          descricao: `Solicitação deletada: ID ${input.id}`,
          tipoDocumento: 'solicitacao',
          idDocumento: input.id,
        });

        return data?.[0];
      } catch (error) {
        console.error('Error in solicitacoes.delete:', error);
        throw error;
      }
    }),
});

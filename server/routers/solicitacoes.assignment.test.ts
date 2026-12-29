import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { sdk } from "../_core/sdk";
import { solicitacoesRouter } from "./solicitacoes";

const { authRequest, logAuditEvent } = vi.hoisted(() => ({ authRequest: vi.fn(), logAuditEvent: vi.fn() }));
vi.mock('../authClient', () => ({ authRequest, sessionToken: () => 'test-session' }));
vi.mock("../auditHelper", () => ({ logAuditEvent }));

const { query, write, insertUsers } = vi.hoisted(() => ({ query: vi.fn(), write: vi.fn(), insertUsers: vi.fn() }));
vi.mock("../dataClient", async () => ({
  callData: async (name: string, args: unknown[]) => {
    const { operations } = await import("../data/operations");
    return operations[name](...args);
  },
}));
vi.mock("../data/postgres", () => {
  function sql(parts: TemplateStringsArray | object, ...values: unknown[]) {
    if (!("raw" in parts)) return parts;
    const statement = parts.join('?');
    if (statement.includes("INSERT INTO auth.users")) return insertUsers(...values);
    if (statement.includes("UPDATE public.solicitacoes") || statement.includes("INSERT INTO public.solicitacoes")) {
      return write(values[0], statement);
    }
    return query(statement, ...values);
  }
  return { sql: Object.assign(sql, { begin: (action: (tx: typeof sql) => unknown) => action(sql) }) };
});

const creatorId = "7d793dd0-24e1-43f4-8453-e70186c7a0d2";
const assigneeId = "202af4e5-3811-4e64-b74b-9b18d68da4f9";
const date = "2026-11-18T10:00:00Z";
const missingAssignmentColumn = Object.assign(new Error("column solic_atribuido_a does not exist"), { code: "42703" });
const missingSchedulingColumn = Object.assign(new Error("column solic_agendamento_responsavel_id does not exist"), { code: "42703" });
const creator = {
  id: 1,
  openId: creatorId,
  name: "Beatriz",
  email: "beatriz@example.test",
  role: "analista",
  loginMethod: "email",
  createdAt: new Date(date),
  updatedAt: new Date(date),
  lastSignedIn: new Date(date),
};

function createContext(user: TrpcContext["user"] = creator): TrpcContext {
  return {
    user,
    req: { headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

function authUser(id: string, name: string) {
  return {
    id,
    email: `${name.toLowerCase()}@example.test`,
    name,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue([]);
});

describe("Limite individual de OS atrasadas", () => {
  const late = { solic_status: "Pendente", solic_data_atividade: "2020-01-01" };
  const orders = [
    { id: 1, ...late },
    { id: 2, ...late, solic_status: "Agendado" },
    { id: 3, ...late, solic_status: "Atrasado" },
    { id: 4, ...late, solic_status: "Concluído" },
    { id: 5, ...late, solic_data_atividade: null },
    { id: 6, ...late, solic_data_atividade: "2099-01-01" },
  ];
  const input = { nomeAtividade: "OS teste", contatoLocal: "João" };

  it("consulta apenas as atrasadas do responsável autenticado", async () => {
    query.mockResolvedValue(orders);
    const caller = solicitacoesRouter.createCaller(createContext());
    expect((await caller.myOverdue()).map(row => row.id)).toEqual([1, 2, 3]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("solic_ativo AND solic_atribuido_a = ?"), creatorId);
    await expect(solicitacoesRouter.createCaller(createContext(null)).myOverdue())
      .rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it.each([3, 4])("bloqueia a gravação com %i atrasadas, inclusive para administrador", async count => {
    query.mockResolvedValueOnce([]).mockResolvedValueOnce(Array.from({ length: count }, (_, id) => ({ id, ...late })));
    const caller = solicitacoesRouter.createCaller(createContext({ ...creator, role: "adminmaster" }));
    await expect(caller.create(input)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("pg_advisory_xact_lock"), creatorId);
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining("solic_atribuido_a = ?"), creatorId);
    expect(insertUsers).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("libera a criação após resolver uma OS e mantém os limites independentes", async () => {
    let current = orders;
    query.mockImplementation((statement, id) => statement.includes("solic_atribuido_a") && id === creatorId ? current : []);
    write.mockImplementation(row => [{ id: 489, ...row }]);
    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.create(input)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const other = solicitacoesRouter.createCaller(createContext({ ...creator, openId: assigneeId }));
    await expect(other.create(input)).resolves.toMatchObject({ assigneeId });
    current = orders.map(row => row.id === 1 ? { ...row, solic_status: "Concluído" } : row);
    await expect(caller.create(input)).resolves.toMatchObject({ assigneeId: creatorId });
  });
});

describe("Pessoa responsável pela OS", () => {
  it("lista usuários ativos do serviço de autenticação", async () => {
    authRequest.mockResolvedValue([authUser(creatorId, "Beatriz"), authUser(assigneeId, "Ana")]);
    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.assignees()).resolves.toEqual([
      { id: assigneeId, name: "Ana" },
      { id: creatorId, name: "Beatriz" },
    ]);
    expect(authRequest).toHaveBeenCalledWith("directory", expect.any(Object));
  });

  it.each([
    { selected: "me", expectedId: creatorId, expectedName: "Beatriz" },
    { selected: assigneeId, expectedId: assigneeId, expectedName: "Ana" },
  ])("permite trocar o responsável de uma OS existente para $expectedName", async ({ selected, expectedId, expectedName }) => {
    authRequest.mockResolvedValue([authUser(expectedId, expectedName)]);
    write.mockImplementation(row => [{ id: 489, ...row }]);

    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.assign({ id: "489", assigneeId: selected })).resolves.toMatchObject({
      assigneeId: expectedId,
      assigneeName: expectedName,
    });
    expect(authRequest).toHaveBeenCalledWith("directory", expect.any(Object));
    expect(write).toHaveBeenCalledWith({
      solic_atribuido_a: expectedId,
      solic_atribuido_a_nome: expectedName,
      solic_atualizado_por: creator.email,
    }, expect.stringContaining("AND solic_ativo"));
    expect(logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ idDocumento: "489" }));
  });

  it.each([undefined, null, "", "   "])("rejeita a criação sem contato local (%j)", async contatoLocal => {
    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.create({ nomeAtividade: "OS teste", contatoLocal: contatoLocal as string }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(write).not.toHaveBeenCalled();
  });

  it.each([{}, { assigneeId: null }, { assigneeId }])("atribui a nova OS ao autor com os dados de criação %j", async legacyInput => {
    write.mockImplementation(row => [{ id: 489, ...row }]);

    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.create({ nomeAtividade: "OS teste", contatoLocal: " João ", ...legacyInput })).resolves.toMatchObject({
      creatorName: "Beatriz",
      assigneeId: creatorId,
      assigneeName: "Beatriz",
    });
    expect(insertUsers).toHaveBeenCalledWith([[creatorId]]);
    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      solic_contato_local: "João",
      solic_criado_por: creator.email,
      solic_criado_por_nome: "Beatriz",
      solic_atribuido_a: creatorId,
      solic_atribuido_a_nome: "Beatriz",
    }), expect.stringContaining("INSERT INTO public.solicitacoes"));
    expect(authRequest).not.toHaveBeenCalled();
  });

  it("detecta quando as colunas ficam disponíveis sem reiniciar o servidor", async () => {
    query.mockRejectedValueOnce(missingAssignmentColumn).mockResolvedValueOnce([]);
    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.assignmentAvailable()).resolves.toBe(false);
    await expect(caller.assignmentAvailable()).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("LIMIT 0"), expect.any(Array));
  });

  it("pede a atualização do banco quando a tabela ainda não aceita a atribuição obrigatória", async () => {
    write.mockRejectedValue(missingAssignmentColumn);

    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.create({ nomeAtividade: "OS teste", contatoLocal: " João " }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(write).toHaveBeenCalledTimes(1);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("recusa usuários indisponíveis antes de atualizar a OS", async () => {
    authRequest.mockResolvedValue([]);
    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.assign({ id: "489", assigneeId })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(write).not.toHaveBeenCalled();
  });

  it("exige uma sessão autenticada para listar usuários e atribuir a OS", async () => {
    const caller = solicitacoesRouter.createCaller(createContext(null));

    await expect(caller.assignees()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.assign({ id: "489", assigneeId: "me" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(authRequest).not.toHaveBeenCalled();
  });

  it("recusa uma sessão inválida ao identificar o autor da OS", async () => {
    const req = createContext().req;
    authRequest.mockRejectedValue(new Error("Sessão inválida"));
    await expect(sdk.authenticateRequest(req)).rejects.toThrow("Sessão inválida");
    expect(authRequest).toHaveBeenCalledWith("session", req);
  });
});

describe("Pessoa responsável pelo agendamento", () => {
  const editorContext = createContext({ ...creator, role: "admin" });
  const vinicius = {
    ...authUser(assigneeId, "Vinicius Bevilacqua"),
    email: "vinicius.bevilaqua@gowifi.com.br",
  };
  const okidathe = {
    ...authUser(creatorId, "Okidathe"),
    email: "okidathe.cocamaro@gowifi.com.br",
  };

  it("lista apenas as duas contas habilitadas para agendamento", async () => {
    authRequest.mockResolvedValue([vinicius, authUser("other", "Outra Pessoa"), okidathe]);
    const caller = solicitacoesRouter.createCaller(editorContext);
    await expect(caller.schedulingAssignees()).resolves.toEqual([
      { id: creatorId, name: "Okidathe Cocamaro" },
      { id: assigneeId, name: "Vinicius Bevilaqua" },
    ]);
  });

  it.each(["admin", "adminmaster", "tecnico"])(
    "permite a %s salvar e remover a atribuição sem sobrescrever o responsável pela OS",
    async role => {
      authRequest.mockResolvedValue([vinicius]);
      const existingRow = { id: 489, solic_atribuido_a: creatorId, solic_atribuido_a_nome: creator.name };
      write.mockImplementation(assignment => [{ ...existingRow, ...assignment }]);
      const caller = solicitacoesRouter.createCaller(createContext({ ...creator, role }));
      await expect(caller.assignScheduler({ id: "489", schedulerId: assigneeId })).resolves.toMatchObject({
        assigneeId: creatorId,
        schedulerId: assigneeId,
        schedulerName: "Vinicius Bevilaqua",
      });
      await expect(caller.assignScheduler({ id: "489", schedulerId: null })).resolves.toMatchObject({
        assigneeId: creatorId,
        schedulerId: null,
        schedulerName: null,
      });
      expect(write).toHaveBeenNthCalledWith(1, {
        solic_agendamento_responsavel_id: assigneeId,
        solic_agendamento_responsavel_nome: "Vinicius Bevilaqua",
        solic_atualizado_por: creator.email,
      }, expect.stringContaining("AND solic_ativo"));
    }
  );

  it("recusa salvar uma conta ativa fora das opções de agendamento", async () => {
    authRequest.mockResolvedValue([authUser(assigneeId, "Ana")]);

    const caller = solicitacoesRouter.createCaller(editorContext);
    await expect(caller.assignScheduler({ id: "489", schedulerId: assigneeId }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(write).not.toHaveBeenCalled();
  });

  it("permite criar uma OS com responsável e sem agendamento antes da migração", async () => {
    write.mockImplementation(row => [{ id: 489, ...row }]);

    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.create({ nomeAtividade: "OS teste", contatoLocal: " João ", schedulerId: null }))
      .resolves.toMatchObject({ assigneeId: creatorId, schedulerId: null });
    expect(write.mock.calls[0][0]).not.toHaveProperty("solic_agendamento_responsavel_id");
  });

  it("envia os UUIDs do autor e do agendador como valores escalares", async () => {
    authRequest.mockResolvedValue([vinicius]);
    write.mockImplementation(row => [{ id: 489, ...row }]);

    const caller = solicitacoesRouter.createCaller(editorContext);
    await caller.create({ nomeAtividade: "OS teste", contatoLocal: " João ", schedulerId: assigneeId });
    expect(insertUsers).toHaveBeenCalledWith([[creatorId], [assigneeId]]);
  });

  it("sinaliza a migração pendente se um agendador foi selecionado na criação", async () => {
    authRequest.mockResolvedValue([vinicius]);
    write.mockRejectedValue(missingSchedulingColumn);

    const caller = solicitacoesRouter.createCaller(editorContext);
    await expect(caller.create({ nomeAtividade: "OS teste", contatoLocal: " João ", schedulerId: assigneeId }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("permite que analistas consultem quem foi atribuído ao agendamento", async () => {
    query.mockResolvedValue([{
      id: 489,
      solic_agendamento_responsavel_id: assigneeId,
      solic_agendamento_responsavel_nome: vinicius.name,
    }]);
    const caller = solicitacoesRouter.createCaller(createContext());
    await expect(caller.getById({ id: "489" })).resolves.toMatchObject({
      schedulerId: assigneeId,
      schedulerName: "Vinicius Bevilaqua",
    });
  });

  it("impede que analistas atribuam, removam ou definam um agendador na criação", async () => {
    const caller = solicitacoesRouter.createCaller(createContext());

    await expect(caller.schedulingAssignees()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.assignScheduler({ id: "489", schedulerId: assigneeId }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.assignScheduler({ id: "489", schedulerId: null }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.create({ nomeAtividade: "OS teste", contatoLocal: " João ", schedulerId: assigneeId }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(write).not.toHaveBeenCalled();
    expect(authRequest).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { equipamentosRouter } from './routers/equipamentos';
import type { TrpcContext } from './_core/context';

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('./dataClient', async () => ({
  callData: async (name: string, args: unknown[]) => {
    const { operations } = await import('./data/operations');
    return operations[name](...args);
  },
}));
vi.mock('./data/postgres', () => ({
  sql: (parts: TemplateStringsArray | object, ...values: unknown[]) =>
    'raw' in parts ? execute(parts.join('?'), ...values) : parts,
}));

const caller = equipamentosRouter.createCaller({
  user: { role: 'admin' },
  req: { headers: {} },
  res: {},
} as TrpcContext);

const tecnicoId = '7d793dd0-24e1-43f4-8453-e70186c7a0d2';
const id = '202af4e5-3811-4e64-b74b-9b18d68da4f9';

describe('Histórico de equipamentos no PostgreSQL', () => {
  beforeEach(() => execute.mockReset());

  it('cria um empréstimo usando as colunas da tabela migrada', async () => {
    execute.mockResolvedValue([{ id, tecnico_id: tecnicoId, status: 'emprestado' }]);
    const row = await caller.create({ tecnicoId, equipamentoNome: 'AP', equipamentoModelo: 'Modelo' });
    expect(row?.id).toBe(id);
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.tecnicos_equipamentos_historico'),
      expect.objectContaining({ tecnico_id: tecnicoId, equipamento_nome: 'AP', status: 'emprestado' }),
    );
  });

  it('consulta somente o histórico ativo do técnico', async () => {
    execute.mockResolvedValue([{ id }]);
    expect(await caller.historicoByTecnico({ tecnicoId })).toEqual([{ id }]);
    expect(execute).toHaveBeenCalledWith(expect.stringContaining('WHERE tecnico_id = ? AND equip_ativo'), tecnicoId);
  });

  it('filtra por status e inclui os dados do técnico', async () => {
    execute.mockResolvedValue([]);
    await caller.historicoByStatus({ status: 'emprestado' });
    expect(execute.mock.calls[1][0]).toContain('LEFT JOIN public.tecnicos');
    expect(execute.mock.calls[0][0]).toContain('e.status = ?');
    expect(execute.mock.calls[0][1]).toBe('emprestado');
  });

  it('atualiza modelo e observações por ID', async () => {
    execute.mockResolvedValue([{ id }]);
    await caller.update({ id, equipamentoModelo: 'Novo modelo', observacoes: 'Alterado' });
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE public.tecnicos_equipamentos_historico'),
      { equipamento_modelo: 'Novo modelo', observacoes: 'Alterado' }, id,
    );
  });

  it('grava a devolução com a data fornecida', async () => {
    execute.mockResolvedValue([{ id, status: 'devolvido' }]);
    const dataDevolucao = '2026-12-20T15:00:00Z';
    await caller.markAsReturned({ id, dataDevolucao });
    expect(execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE public.tecnicos_equipamentos_historico'),
      { status: 'devolvido', data_devolucao: dataDevolucao }, id);
  });

  it('inativa o registro ao excluir', async () => {
    execute.mockResolvedValue([]);
    await caller.delete({ id });
    expect(execute).toHaveBeenCalledWith(expect.stringContaining('SET equip_ativo = false'), id);
  });

  it('rejeita um empréstimo sem nome antes do acesso à tabela', async () => {
    await expect(caller.create({ tecnicoId } as any)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
});

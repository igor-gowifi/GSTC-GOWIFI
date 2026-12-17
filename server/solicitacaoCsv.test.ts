import { describe, expect, it } from 'vitest';
import { generateSolicitacoesCsv } from './solicitacaoCsv';
import type { SolicitacaoExportRow } from '../shared/solicitacaoExport';

async function* rows(...items: SolicitacaoExportRow[]) {
  yield* items;
}

describe('CSV de solicitações', () => {
  it('inclui BOM, colunas estáveis e preserva acentos, delimitadores, aspas e quebras de linha', async () => {
    const csv = generateSolicitacoesCsv(rows({
      id: 42,
      solic_nome: 'Instalação, São Paulo',
      solic_data_criacao: '2026-11-16T23:59:59.999Z',
      solic_observacoes: 'Linha 1; "prioritário"\nLinha 2',
    }, { id: 43, solic_latitude: 0 }));

    const first = await csv.next();
    const second = await csv.next();
    expect(first.value).toMatch(/^\uFEFF"#";"ID";"Nome da Atividade"/);
    expect(first.value).toContain('"1";"42";"Instalação, São Paulo"');
    expect(first.value).toContain('"16/11/2026"');
    expect(first.value).toContain('"Linha 1; ""prioritário""\nLinha 2"\r\n');
    expect(second.value).toMatch(/^"2";"43";/);
    expect(second.value).toContain(';"0";');
    expect((await csv.next()).done).toBe(true);
  });

  it('mantém valores numéricos e protege texto interpretado como fórmula', async () => {
    const { value } = await generateSolicitacoesCsv(rows({
      id: 42,
      solic_nome: '=1+1',
      solic_latitude: '-23.55',
    })).next();
    expect(value).toContain(`"'=1+1"`);
    expect(value).toContain('"-23.55"');
  });

  it('não gera arquivo quando não há solicitações', async () => {
    expect((await generateSolicitacoesCsv(rows()).next()).done).toBe(true);
  });
});

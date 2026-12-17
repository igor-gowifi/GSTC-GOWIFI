import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { generateSolicitacoesExcel } from './solicitacaoExcel';
import { generateSolicitacoesCsv } from './solicitacaoCsv';

async function* rows(count: number) {
  for (let id = 1; id <= count; id++) {
    yield {
      id,
      solic_nome: `Instalação ${id}`,
      solic_data_criacao: '2026-11-16',
      solic_data_atividade: id === 3 ? '0001-12-01' : '2026-12-01',
      solic_data_conclusao: id % 2 === 0 ? '2026-12-02' : null,
    };
  }
}

describe('Exportação de solicitações em Excel', () => {
  it('produz as mesmas colunas, datas e registros do CSV em todas as páginas', async () => {
    const count = 1001;
    const excel = await generateSolicitacoesExcel(rows(count)).next();
    expect(excel.done).toBe(false);
    const workbook = XLSX.read(excel.value, { type: 'buffer' });
    const records = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Solicitações'], {
      header: 1, raw: false, defval: '',
    });
    expect(records).toHaveLength(count + 1);
    expect(records[1].slice(17, 21)).toEqual(['16/11/2026', '01/12/2026', '', '-']);
    expect(records[2][20]).toBe('02/12/2026');
    expect(records[3][18]).toBe('01/12/0001');

    let csv = '';
    for await (const chunk of generateSolicitacoesCsv(rows(count))) csv += chunk;
    const parsed = XLSX.read(Buffer.from(csv), { type: 'buffer', raw: true, FS: ';' });
    const csvRecords = XLSX.utils.sheet_to_json(parsed.Sheets[parsed.SheetNames[0]], { header: 1, defval: '' });
    expect(csvRecords).toHaveLength(records.length);
    records.forEach((record, index) => expect(csvRecords[index]).toEqual(record));
  });

  it('sinaliza resultado vazio sem gerar uma planilha', async () => {
    expect((await generateSolicitacoesExcel(rows(0)).next()).done).toBe(true);
  });
});

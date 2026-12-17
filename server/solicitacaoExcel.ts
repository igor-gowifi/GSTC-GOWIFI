import * as XLSX from 'xlsx';
import { toSolicitacaoExportRecord, type SolicitacaoExportRow } from '../shared/solicitacaoExport';

const rowsPerSheet = 1_048_576 - 1; // Reserve the first row for column headers.
const columnWidths = [
  4, 10, 25, 15, 15, 15, 15, 15, 20, 10, 15, 15, 15, 5, 12, 12,
  12, 15, 15, 15, 15, 15, 15, 15, 15, 12, 20, 15, 15, 20, 30,
];

export async function* generateSolicitacoesExcel(rows: AsyncIterable<SolicitacaoExportRow>) {
  const workbook = XLSX.utils.book_new();
  let sheet: XLSX.WorkSheet | undefined;
  let number = 0;
  for await (const row of rows) {
    const record = toSolicitacaoExportRecord(row, ++number);
    if (!sheet || (number - 1) % rowsPerSheet === 0) {
      sheet = XLSX.utils.aoa_to_sheet([Object.keys(record)], { dense: true });
      sheet['!cols'] = columnWidths.map(wch => ({ wch }));
      const page = workbook.SheetNames.length + 1;
      XLSX.utils.book_append_sheet(workbook, sheet, page === 1 ? 'Solicitações' : `Solicitações ${page}`);
    }
    XLSX.utils.sheet_add_aoa(sheet, [Object.values(record)], { origin: -1 });
  }
  if (sheet) {
    yield XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
  }
}

import { toSolicitacaoExportRecord, type SolicitacaoExportRow } from '../shared/solicitacaoExport';

function csvLine(values: (string | number)[]) {
  return values.map(value => {
    let text = String(value);
    const startsLikeFormula = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(text);
    const signedNumber = /^[+-]?\d+(?:[.,]\d+)?$/.test(text);
    if (typeof value === 'string' && text !== '-' && startsLikeFormula && !signedNumber) {
      text = `'${text}`;
    }
    return `"${text.replaceAll('"', '""')}"`;
  }).join(';') + '\r\n';
}

export async function* generateSolicitacoesCsv(rows: AsyncIterable<SolicitacaoExportRow>) {
  let number = 0;
  for await (const row of rows) {
    const record = toSolicitacaoExportRecord(row, ++number);
    const line = csvLine(Object.values(record));
    yield number === 1 ? `\uFEFF${csvLine(Object.keys(record))}${line}` : line;
  }
}

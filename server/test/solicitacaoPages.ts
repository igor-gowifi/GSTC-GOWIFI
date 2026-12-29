import { vi } from 'vitest';

export const page = vi.fn<(statement: string, limit: number, offset: number) => Promise<object[]>>();

export function queryForRows(rows: object[] = []) {
  page.mockImplementation(async (_, limit, offset) => rows.slice(offset, offset + limit));
}

// Render tagged fragments for assertions and simulate only the final paginated read.
export function sql(parts: TemplateStringsArray | string | string[], ...args: any[]) {
  if (typeof parts === 'string') return '"' + parts + '"';
  if (!('raw' in parts)) return parts.join(',');
  if (parts[1] === ' LIMIT 1000 OFFSET ') return page(args[0], 1000, args[1]);
  return parts.reduce((text, part, index) => text + String(args[index - 1]) + part);
}

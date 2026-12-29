import type { operations } from './data/operations';

type Operations = typeof operations;

export async function callData<K extends keyof Operations>(
  operation: K,
  args: Parameters<Operations[K]>,
  signal?: AbortSignal,
): Promise<Awaited<ReturnType<Operations[K]>>> {
  const { DATA_API_URL, DATA_API_TOKEN } = process.env;
  if (!DATA_API_URL || !DATA_API_TOKEN) throw new Error('Serviço de dados não configurado.');

  const response = await fetch(DATA_API_URL + '/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + DATA_API_TOKEN },
    body: JSON.stringify({ operation, args }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message), { code: result.code });
  return result.data;
}

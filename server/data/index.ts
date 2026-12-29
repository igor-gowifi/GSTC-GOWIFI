import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { operations } from './operations';
import { sql } from './postgres';

const token = process.env.DATA_API_TOKEN;
if (!token) throw new Error('Token interno ausente.');
const expected = Buffer.from('Bearer ' + token);
const app = express();

app.get('/health', async (_req, res) => {
  try {
    await sql`SELECT 1 FROM public.solicitacoes LIMIT 1`;
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

app.use((req, res, next) => {
  const supplied = Buffer.from(req.headers.authorization ?? '');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    res.sendStatus(401);
    return;
  }
  next();
});

app.post('/query', express.json({ limit: '1mb' }), async (req, res) => {
  const { operation, args } = req.body ?? {};
  if (typeof operation !== 'string' || !Object.hasOwn(operations, operation) || !Array.isArray(args)) {
    res.status(400).json({ message: 'Operação inválida.' });
    return;
  }
  try {
    const execute = operations[operation as keyof typeof operations] as (...args: any[]) => Promise<unknown>;
    const data = await execute(...args);
    res.json({ data });
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    console.error('Falha na operação', operation, code);
    const message = code === '42703' && error instanceof Error ? error.message : 'Falha na operação de dados.';
    res.status(500).json({ code, message });
  }
});

const server = app.listen(3002, '0.0.0.0');
process.once('SIGTERM', () => {
  server.close();
  void sql.end({ timeout: 5 });
});

import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { ZodError } from 'zod';
import { db, initialize } from './db';
import { AuthError, execute } from './accounts';

const secret = process.env.AUTH_API_TOKEN;
if (!secret) throw new Error('Credencial interna ausente.');
const expected = Buffer.from('Bearer ' + secret);
const app = express();
app.disable('x-powered-by');
app.get('/health', async (_req, res) => {
  try {
    await db`SELECT 1 FROM accounts LIMIT 1`;
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

app.post('/auth', express.json({ limit: '8kb' }), async (req, res) => {
  const supplied = Buffer.from(req.headers.authorization ?? '');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    res.sendStatus(401);
    return;
  }
  res.set('Cache-Control', 'no-store');
  try {
    const { operation, token, payload } = req.body;
    res.json(await execute(operation, token, payload));
  } catch (error) {
    if (error instanceof AuthError) res.status(error.status).json({ message: error.message });
    else if (error instanceof ZodError) res.status(400).json({ message: 'Verifique os dados e use uma senha com pelo menos 8 caracteres.' });
    else if (error instanceof db.PostgresError && error.code === '23505') res.status(409).json({ message: 'E-mail já cadastrado.' });
    else {
      console.error('Falha na autenticação', error instanceof Error ? error.name : 'Erro');
      res.status(500).json({ message: 'Serviço de autenticação indisponível.' });
    }
  }
});

await initialize();
const server = app.listen(3003, '0.0.0.0');
process.once('SIGTERM', () => {
  server.close();
  void db.end({ timeout: 5 });
});

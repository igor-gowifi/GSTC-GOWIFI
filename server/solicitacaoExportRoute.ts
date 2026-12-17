import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { TRPCError } from '@trpc/server';
import { sdk } from './_core/sdk';
import { generateSolicitacoesCsv } from './solicitacaoCsv';
import { generateSolicitacoesExcel } from './solicitacaoExcel';
import { assertSolicitacaoFilterAccess, iterateSolicitacoesForExport, solicitacaoExportInput } from './solicitacaoQueries';
import { createSupabaseServerClient } from './supabaseUsers';

export async function exportSolicitacoes(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user) {
    res.status(401).json({ message: 'A sessão expirou. Entre novamente para exportar.' });
    return;
  }

  const parsed = solicitacaoExportInput.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0]?.message || 'Confira os filtros da exportação.' });
    return;
  }

  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) controller.abort();
  };
  res.once('close', onClose);

  try {
    assertSolicitacaoFilterAccess(parsed.data, user.role);
    const rows = iterateSolicitacoesForExport(createSupabaseServerClient(), parsed.data, controller.signal);
    const excel = req.params.format === 'xlsx';
    const file = excel ? generateSolicitacoesExcel(rows) : generateSolicitacoesCsv(rows);
    try {
      const { value: firstChunk, done } = await file.next();
      if (done) {
        res.status(204).end();
        return;
      }

      const timestamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
      res.status(200).set({
        'Content-Type': excel
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="solicitacoes_${timestamp}.${excel ? 'xlsx' : 'csv'}"`,
      });
      const body = Readable.from((async function* () {
        yield firstChunk;
        yield* file;
      })(), { objectMode: false });
      await pipeline(body, res, { signal: controller.signal });
    } finally {
      await file.return(undefined);
    }
  } catch (error) {
    if (controller.signal.aborted || res.destroyed) return;
    if (error instanceof TRPCError && error.code === 'FORBIDDEN') {
      res.status(403).json({ message: error.message });
      return;
    }
    console.error('[Solicitações] Erro na exportação:', error);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.removeHeader('Content-Disposition');
    res.removeHeader('Content-Type');
    res.status(500).json({ message: 'Não foi possível gerar o arquivo. Tente novamente.' });
  } finally {
    res.off('close', onClose);
  }
}

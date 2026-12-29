import { useState } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { Link } from 'wouter';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDatePtBr } from '@/lib/dateFormatter';
import { trpc } from '@/lib/trpc';
import { overdueCreationLimit } from '@shared/solicitacaoFilters';

type OverdueOrder = {
  id: string | number;
  solic_nome?: string | null;
  solic_data_atividade?: string | null;
};

export function OverdueList({ orders, onSelect }: { orders: OverdueOrder[]; onSelect?: () => void }) {
  return (
    <ul className="max-h-[40dvh] divide-y overflow-y-auto rounded-lg border bg-background">
      {orders.map(order => (
        <li key={order.id}>
          <Link href={`/detalhes/${order.id}`} onClick={onSelect}
            className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted focus-visible:outline-ring">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">OS {order.id} · {order.solic_nome || 'Sem nome'}</p>
              {order.solic_data_atividade && (
                <p className="text-xs text-muted-foreground">Atividade em {formatDatePtBr(order.solic_data_atividade)}</p>
              )}
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function OverdueNotice() {
  const { data: orders = [] } = trpc.solicitacoes.myOverdue.useQuery(undefined, {
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const [acknowledged, setAcknowledged] = useState<Set<string | number>>(new Set());
  const open = orders.some(order => !acknowledged.has(order.id));
  const dismiss = () => setAcknowledged(new Set(orders.map(order => order.id)));
  const blocked = orders.length >= overdueCreationLimit;

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) dismiss(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className={blocked ? 'size-5 text-red-600' : 'size-5 text-amber-600'} />
            {orders.length === 1 ? 'Você tem 1 OS atrasada' : `Você tem ${orders.length} OS atrasadas`}
          </DialogTitle>
          <DialogDescription>
            {blocked
              ? `A criação de novas solicitações está bloqueada. Atualize as OS abaixo até restarem no máximo ${overdueCreationLimit - 1} atrasadas.`
              : `Revise as OS abaixo. A criação de novas solicitações é bloqueada ao atingir ${overdueCreationLimit} atrasadas.`}
          </DialogDescription>
        </DialogHeader>
        <OverdueList orders={orders} onSelect={dismiss} />
        <DialogFooter>
          <Button onClick={dismiss}>Entendi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

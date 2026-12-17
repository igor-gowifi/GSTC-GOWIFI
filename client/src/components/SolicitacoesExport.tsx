import { Loader2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  getDateFieldDisplayName,
  getDateFieldFromSortBy,
  getSolicitacaoCalendarDate,
  solicitacaoDateFields,
  type DateFieldType,
} from '@shared/solicitacaoFilters';
import type { ExportFormat, ExportOptions } from '@shared/solicitacaoExport';

type SolicitacoesExportProps = {
  format: ExportFormat;
  sortBy: string;
  activeFilters: string[];
  onClose: () => void;
  onExport: (options: ExportOptions, applyFilters: boolean) => Promise<'downloaded' | 'empty'>;
};

function getPeriodError(startDate: string, endDate: string, today: string) {
  if (startDate > today || endDate > today) {
    return 'A data inicial e a data final devem ser de hoje ou anteriores.';
  }
  if (startDate && endDate && startDate > endDate) {
    return 'A data inicial deve ser igual ou anterior à data final.';
  }
}

export function SolicitacoesExport({ format, sortBy, activeFilters, onClose, onExport }: SolicitacoesExportProps) {
  const formatLabel = format === 'xlsx' ? 'Excel' : 'CSV';
  const [scope, setScope] = useState<ExportOptions['scope']>('period');
  const [dateField, setDateField] = useState(getDateFieldFromSortBy(sortBy));
  const [applyFilters, setApplyFilters] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<'empty' | 'error'>();
  const returnFocus = useRef<HTMLElement | null>(null);
  const startId = useId();
  const endId = useId();
  const errorId = useId();
  const scopeId = useId();
  const fieldId = useId();
  const filterId = useId();
  const today = getSolicitacaoCalendarDate();
  const byPeriod = scope === 'period';
  const missingPeriod = byPeriod && !startDate && !endDate;
  const dateError = byPeriod ? getPeriodError(startDate, endDate, today) : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missingPeriod || isExporting) return;
    if (byPeriod && getPeriodError(startDate, endDate, getSolicitacaoCalendarDate())) return;

    setIsExporting(true);
    setNotice(undefined);
    try {
      const options: ExportOptions = scope === 'period'
        ? { scope, campoData: dateField, dataInicial: startDate || undefined, dataFinal: endDate || undefined }
        : { scope };
      const result = await onExport(options, scope === 'filtered' || (byPeriod && applyFilters));
      if (result === 'empty') {
        setNotice('empty');
      } else {
        onClose();
      }
    } catch {
      setNotice('error');
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !isExporting) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={!isExporting}
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={event => {
          if (returnFocus.current?.isConnected) {
            event.preventDefault();
            returnFocus.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Exportar solicitações em {formatLabel}</DialogTitle>
          <DialogDescription>
            {scope === 'all'
              ? 'Inclui todas as solicitações ativas que você pode acessar. A busca, os filtros e as datas serão ignorados.'
              : 'O arquivo inclui os resultados de todas as páginas.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} aria-busy={isExporting} className="space-y-4">
          <RadioGroup
            aria-label="Quais solicitações exportar"
            className="flex flex-wrap gap-x-5 gap-y-3"
            disabled={isExporting}
            value={scope}
            onValueChange={value => {
              setScope(value as ExportOptions['scope']);
              setNotice(undefined);
            }}
          >
            <Label htmlFor={`${scopeId}-period`}>
              <RadioGroupItem id={`${scopeId}-period`} value="period" />
              Por período
            </Label>
            {activeFilters.length > 0 && (
              <Label htmlFor={`${scopeId}-filtered`}>
                <RadioGroupItem id={`${scopeId}-filtered`} value="filtered" />
                Filtros da tela
              </Label>
            )}
            <Label htmlFor={`${scopeId}-all`}>
              <RadioGroupItem id={`${scopeId}-all`} value="all" />
              Exportar tudo
            </Label>
          </RadioGroup>

          {byPeriod && (
            <div className="space-y-2">
              <Label htmlFor={fieldId}>Filtrar por</Label>
              <Select value={dateField} disabled={isExporting} onValueChange={value => {
                setDateField(value as DateFieldType);
                setNotice(undefined);
              }}>
                <SelectTrigger id={fieldId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {solicitacaoDateFields.map(field => (
                    <SelectItem key={field} value={field}>{getDateFieldDisplayName(field)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className={byPeriod ? 'grid gap-3 sm:grid-cols-2' : 'hidden'}>
            <div className="min-w-0 space-y-2">
              <Label htmlFor={startId}>Data inicial</Label>
              <Input
                id={startId}
                disabled={!byPeriod || isExporting}
                type="date"
                value={startDate}
                min="0001-01-01"
                max={today}
                aria-invalid={Boolean(dateError)}
                aria-describedby={dateError ? errorId : undefined}
                onChange={event => {
                  setStartDate(event.target.value);
                  setNotice(undefined);
                }}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor={endId}>Data final</Label>
              <Input
                id={endId}
                disabled={!byPeriod || isExporting}
                type="date"
                value={endDate}
                min="0001-01-01"
                max={today}
                aria-invalid={Boolean(dateError)}
                aria-describedby={dateError ? errorId : undefined}
                onChange={event => {
                  setEndDate(event.target.value);
                  setNotice(undefined);
                }}
              />
            </div>
          </div>

          {byPeriod && !dateError && (
            <p className="text-sm text-muted-foreground">
              Informe pelo menos uma data. O período inclui o primeiro e o último dia.
            </p>
          )}
          {dateError && (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {dateError}
            </p>
          )}
          {activeFilters.length > 0 && scope !== 'all' && (
            <div className="space-y-1 rounded-md bg-muted p-3">
              {byPeriod && (
                <Label htmlFor={filterId}>
                  <Checkbox
                    id={filterId}
                    disabled={isExporting}
                    checked={applyFilters}
                    onCheckedChange={checked => {
                      setApplyFilters(checked === true);
                      setNotice(undefined);
                    }}
                  />
                  Aplicar também os filtros da tela
                </Label>
              )}
              <p className="text-sm text-muted-foreground">{activeFilters.join(' · ')}</p>
            </div>
          )}
          {notice === 'empty' && (
            <p role="status" className="text-sm text-muted-foreground">
              Nenhuma solicitação encontrada para essa seleção.
            </p>
          )}
          {notice === 'error' && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível exportar as solicitações. Tente novamente.
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isExporting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={missingPeriod || Boolean(dateError) || isExporting}>
              {isExporting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {isExporting ? `Gerando ${formatLabel}…` : `Exportar ${formatLabel}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

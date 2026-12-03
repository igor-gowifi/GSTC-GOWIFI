import { useState, type ComponentProps } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { BarChart, Bar, Rectangle, Text, PieChart, Pie, Cell, Sector, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, type PieLabelRenderProps } from 'recharts';

interface Solicitacao {
  solic_id?: string;
  solic_status?: string;
  solic_data_criacao?: string;
  solic_data_conclusao?: string;
  solic_projeto?: string;
  [key: string]: any;
}

interface DashboardChartsProps {
  solicitacoes: Solicitacao[];
  isLoading?: boolean;
  sortBy?: 'data-criacao' | 'data-atividade' | 'data-conclusao';
}

// Status colors: Agendado (blue), Concluído (green), Pendente (yellow), Improdutivo (red)
const getStatusColor = (status: string): string => {
  const normalizedStatus = status?.toLowerCase().trim() || '';
  // Match exact status values from database (singular forms)
  switch (normalizedStatus) {
    case 'agendado':
      return '#3b82f6'; // Blue
    case 'concluido':
    case 'concluído':
      return '#10b981'; // Green
    case 'pendente':
      return '#f59e0b'; // Yellow
    case 'improdutivo':
      return '#ef4444'; // Red
    default:
      return '#8b5cf6'; // Purple (default)
  }
};

const statusCountFormat = new Intl.NumberFormat('pt-BR');
const statusPercentFormat = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  maximumFractionDigits: 1,
});

function renderStatusPercentage({ cx, cy, midAngle, outerRadius, percent }: PieLabelRenderProps) {
  if (percent === undefined || percent < 0.1) return null;

  const angle = -midAngle * Math.PI / 180;
  const radius = Number(outerRadius) * 0.62;

  return (
    <text
      x={Number(cx) + radius * Math.cos(angle)}
      y={Number(cy) + radius * Math.sin(angle)}
      textAnchor="middle"
      dominantBaseline="central"
      className="pointer-events-none fill-black text-xs font-bold"
    >
      {statusPercentFormat.format(percent)}
    </text>
  );
}

function renderSelectedStatusSector(props: ComponentProps<typeof Sector>) {
  return <Sector {...props} outerRadius={(props.outerRadius ?? 0) + 5} />;
}

function StatusDistributionChart({ solicitacoes }: { solicitacoes: Solicitacao[] }) {
  const [selectedStatusName, setSelectedStatusName] = useState<string>();

  // Calculate status distribution
  const statusData = solicitacoes.reduce((acc, sol) => {
    const status = sol.solic_status || 'Desconhecido';
    const existing = acc.find(item => item.name === status);
    if (existing) {
      existing.value += 1;
    } else {
      acc.push({ name: status, value: 1 });
    }
    return acc;
  }, [] as { name: string; value: number }[])
    .sort((a, b) => b.value - a.value)
    .map(item => ({
      ...item,
      color: getStatusColor(item.name),
      count: statusCountFormat.format(item.value),
      percentage: statusPercentFormat.format(item.value / solicitacoes.length),
    }));
  const selectedStatusIndex = Math.max(0, statusData.findIndex(item => item.name === selectedStatusName));
  const selectedStatus = statusData[selectedStatusIndex];

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Distribuição por Status</CardTitle>
        {selectedStatus && (
          <span className="inline-flex items-baseline gap-1.5 rounded-md border bg-muted/50 px-2.5 py-1 text-xs">
            Total <strong className="text-sm tabular-nums">{statusCountFormat.format(solicitacoes.length)}</strong>
          </span>
        )}
      </CardHeader>
      <CardContent className="@container">
        {selectedStatus ? (
          <div className="space-y-4">
            <div className="grid items-center gap-4 @min-[22rem]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
              <div className="aspect-square w-full max-w-60 justify-self-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart margin={{ top: 6, right: 6, bottom: 6, left: 6 }}>
                    <Pie
                      data={statusData}
                      dataKey="value"
                      startAngle={90}
                      endAngle={-270}
                      outerRadius="98%"
                      labelLine={false}
                      label={renderStatusPercentage}
                      activeIndex={selectedStatusIndex}
                      activeShape={renderSelectedStatusSector}
                      onClick={(_entry, index) => setSelectedStatusName(statusData[index].name)}
                      className="cursor-pointer"
                    >
                      {statusData.map(item => <Cell key={item.name} fill={item.color} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <ul aria-label="Status das solicitações" className="min-w-0 space-y-1">
                {statusData.map(item => {
                  const isSelected = item === selectedStatus;

                  return (
                    <li key={item.name}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedStatusName(item.name)}
                        style={isSelected ? {
                          borderColor: item.color,
                          backgroundColor: `color-mix(in srgb, ${item.color} 15%, transparent)`,
                        } : undefined}
                        className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className="min-w-0 flex-1 text-xs font-semibold [overflow-wrap:anywhere]">{item.name}</span>
                        <span className="shrink-0 text-xs whitespace-nowrap tabular-nums">{item.count} · {item.percentage}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div role="status" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border bg-muted/50 px-3 py-2 text-xs">
              <span className="font-semibold [overflow-wrap:anywhere]">{selectedStatus.name}</span>
              <span className="tabular-nums">{selectedStatus.count} · {selectedStatus.percentage}</span>
            </div>
          </div>
        ) : (
          <div className="h-64 flex items-center justify-center text-muted-foreground">
            Nenhum dado disponível
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface RequestCountDatum {
  label: string;
  count: number;
}

interface RequestsColumnChartProps {
  title: string;
  data: RequestCountDatum[];
  formatTick?: (label: string) => string;
  minColumnWidth?: number;
}

interface ColumnShape {
  x: number;
  y: number;
  width: number;
  height: number;
  background: { y: number; height: number };
  payload: RequestCountDatum;
}

interface ColumnTick {
  x: number;
  y: number;
  width: number;
  visibleTicksCount: number;
  payload: { value: string };
}

const requestChartConfig = {
  count: { label: 'Solicitações', color: '#3b82f6' },
};

function formatRequestCount(count: number) {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? 'solicitação' : 'solicitações'}`;
}

function RequestsColumnChart({ title, data, formatTick, minColumnWidth = 54 }: RequestsColumnChartProps) {
  const [selectedLabel, setSelectedLabel] = useState<string>();
  const selected = data.find(item => item.label === selectedLabel);

  function renderColumn(props: unknown) {
    const { x, y, width, height, background, payload } = props as ColumnShape;
    const isSelected = payload.label === selectedLabel;
    const selectColumn = () => setSelectedLabel(payload.label);

    return (
      <g
        role="button"
        tabIndex={0}
        aria-label={`${payload.label}, ${formatRequestCount(payload.count)}`}
        aria-pressed={isSelected}
        className="group/column cursor-pointer outline-none"
        onClick={selectColumn}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectColumn();
          }
        }}
      >
        <rect
          aria-hidden="true"
          x={x - 4}
          y={background.y}
          width={width + 8}
          height={background.height}
          rx={6}
          fill="var(--color-count)"
          fillOpacity={isSelected ? 0.16 : 0}
          strokeWidth={2}
          className="stroke-transparent group-hover/column:[fill-opacity:0.1] group-focus-visible/column:stroke-ring"
        />
        <Rectangle
          aria-hidden="true"
          x={x}
          y={y}
          width={width}
          height={height}
          radius={[5, 5, 0, 0]}
          fill="var(--color-count)"
        />
      </g>
    );
  }

  function renderTick({ x, y, width, visibleTicksCount, payload }: ColumnTick) {
    const label = formatTick ? formatTick(payload.value) : payload.value;

    return (
      <Text
        x={x}
        y={y}
        width={width / visibleTicksCount - 6}
        maxLines={2}
        lineHeight="1.2em"
        textAnchor="middle"
        verticalAnchor="start"
        fill="var(--muted-foreground)"
        style={{ fontSize: 11 }}
      >
        {label}
      </Text>
    );
  }

  return (
    <Card className="min-w-0 gap-4">
      <CardHeader>
        <CardTitle className="leading-snug">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {data.length > 0 ? (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <ChartContainer
                config={requestChartConfig}
                className="h-64 w-full aspect-auto"
                style={{ minWidth: data.length * minColumnWidth + 46 }}
              >
                <BarChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: 0 }} barCategoryGap="23%">
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
                  <XAxis
                    dataKey="label"
                    interval={0}
                    height={42}
                    tickLine={false}
                    tickMargin={10}
                    axisLine={{ stroke: 'var(--border)' }}
                    tick={renderTick}
                  />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tickMargin={8} width={38} />
                  <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator className="max-w-56 break-words" />} />
                  <Bar dataKey="count" name="Solicitações" maxBarSize={42} isAnimationActive={false} shape={renderColumn} />
                </BarChart>
              </ChartContainer>
            </div>

            <div role="status" className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border bg-muted/50 px-3 py-2 text-xs">
              {selected ? (
                <>
                  <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{selected.label}</span>
                  <span className="rounded-md bg-blue-500/10 px-2 py-1 font-semibold tabular-nums text-blue-700 dark:text-blue-300">
                    {formatRequestCount(selected.count)}
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">Selecione uma coluna para ver os detalhes.</span>
              )}
            </div>
          </div>
        ) : (
          <div className="flex h-64 items-center justify-center text-muted-foreground">
            Nenhum dado disponível
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function DashboardCharts({ solicitacoes, isLoading = false, sortBy = 'data-criacao' }: DashboardChartsProps) {
  // Type for timeline data with timestamp
  interface TimelineItem {
    date: string;
    count: number;
    timestamp?: number;
  }
  // Get the date field based on sortBy
  const getDateField = (sortByValue: string): keyof Solicitacao => {
    switch (sortByValue) {
      case 'data-atividade':
        return 'solic_data_atividade';
      case 'data-conclusao':
        return 'solic_data_conclusao';
      default:
        return 'solic_data_criacao';
    }
  };

  const dateField = getDateField(sortBy);
  const dateFieldLabel = sortBy === 'data-atividade' ? 'Atividade' : sortBy === 'data-conclusao' ? 'Conclusão' : 'Criação';

  // Calculate timeline (requests by date) - based on sortBy
  const timelineData = solicitacoes.reduce((acc, sol) => {
    const dateValue = sol[dateField];
    const date = dateValue ? new Date(dateValue as string).toLocaleDateString('pt-BR') : 'Desconhecido';
    const existing = acc.find(item => item.date === date);
    if (existing) {
      existing.count += 1;
    } else {
      acc.push({ date, count: 1, timestamp: dateValue ? new Date(dateValue as string).getTime() : 0 });
    }
    return acc;
  }, [] as TimelineItem[])
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)) // Sort by timestamp (oldest first)
    .slice(-7) // Last 7 days
    .map(({ date, count }) => ({ label: date, count }));

  // Calculate completion rate
  const completedCount = solicitacoes.filter(sol => {
    const status = sol.solic_status?.toLowerCase().trim() || '';
    return status === 'concluído' || status === 'concluido';
  }).length;
  const completionRate = solicitacoes.length > 0 ? Math.round((completedCount / solicitacoes.length) * 100) : 0;

  // Calculate by project
  const projectData = solicitacoes.reduce((acc, sol) => {
    const projeto = sol.solic_projeto || 'Sem Projeto';
    const existing = acc.find(item => item.label === projeto);
    if (existing) {
      existing.count += 1;
    } else {
      acc.push({ label: projeto, count: 1 });
    }
    return acc;
  }, [] as RequestCountDatum[]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Carregando...</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 bg-muted animate-pulse rounded" />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <StatusDistributionChart solicitacoes={solicitacoes} />

      <RequestsColumnChart
        key={dateField}
        title={`Solicitações por Data de ${dateFieldLabel} (Últimos 7 dias)`}
        data={timelineData}
        formatTick={label => label.split('/').slice(0, 2).join('/')}
        minColumnWidth={42}
      />

      {/* Completion Rate */}
      <Card>
        <CardHeader>
          <CardTitle>Taxa de Conclusão</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center h-64">
            <div className="text-4xl font-bold text-blue-600">{completionRate}%</div>
            <div className="text-sm text-muted-foreground mt-2">
              {completedCount} de {solicitacoes.length} concluídas
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2 mt-4">
              <div
                className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                style={{ width: `${completionRate}%` }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <RequestsColumnChart title="Solicitações por Projeto" data={projectData} />
    </div>
  );
}

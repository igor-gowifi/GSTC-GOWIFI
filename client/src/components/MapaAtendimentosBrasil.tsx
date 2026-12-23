import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Card } from '@/components/ui/card';
import { getSolicitacaoStatusKey, getSolicitacaoStatusLabel } from '@shared/solicitacaoFilters';

export interface AtendimentoMapaItem {
  id: number | string;
  solic_nome?: string | null;
  solic_projeto?: string | null;
  solic_cidade?: string | null;
  solic_uf?: string | null;
  solic_status?: string | null;
  solic_latitude?: number | string | null;
  solic_longitude?: number | string | null;
  solic_freshdesk?: string | null;
}

interface MapaAtendimentosBrasilProps {
  solicitacoes: AtendimentoMapaItem[];
  onSelectOs?: (id: number | string) => void;
}

// Cores alinhadas ao gráfico "Distribuição por Status" do Dashboard
const STATUS_COLORS: Record<string, string> = {
  concluido: '#10b981',        // Verde (Concluído)
  improdutivo: '#ef4444',      // Vermelho (Improdutivo)
  pendente: '#f59e0b',         // Laranja/Âmbar (Pendente)
  agendado: '#3b82f6',         // Azul (Agendado)
  aguardando_claro: '#8b5cf6', // Roxo (Aguardando Claro)
  cancelada: '#a855f7',        // Lilás (Cancelada)
  atrasado: '#dc2626',         // Vermelho escuro (Atrasado)
};

function getStatusColor(status?: string | null): string {
  const key = getSolicitacaoStatusKey(status || '');
  return STATUS_COLORS[key] || '#64748b';
}

export const MapaAtendimentosBrasil: React.FC<MapaAtendimentosBrasilProps> = ({
  solicitacoes,
  onSelectOs,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  // Inicializa o mapa centralizado no Brasil apenas uma vez
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-14.235, -51.9253], // Centro geográfico do Brasil
      zoom: 4,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Atualiza os pins sempre que os filtros do Dashboard mudarem
  useEffect(() => {
    const layer = markersLayerRef.current;
    const map = mapInstanceRef.current;
    if (!layer || !map) return;

    layer.clearLayers();

    const validPoints: [number, number][] = [];

    solicitacoes.forEach((item) => {
      const lat = Number(item.solic_latitude);
      const lng = Number(item.solic_longitude);

      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) {
        return;
      }

      const color = getStatusColor(item.solic_status);
      const statusKey = getSolicitacaoStatusKey(item.solic_status || '');
      const statusLabel = statusKey ? getSolicitacaoStatusLabel(statusKey) : item.solic_status || '-';

      const marker = L.circleMarker([lat, lng], {
        radius: 7,
        fillColor: color,
        color: '#ffffff',
        weight: 1.5,
        opacity: 1,
        fillOpacity: 0.9,
      });

      const popupHtml = `
        <div style="font-family: sans-serif; font-size: 12px; min-width: 180px;">
          <div style="font-weight: 700; margin-bottom: 4px;">
            OS-${item.id} ${item.solic_freshdesk ? `(#${item.solic_freshdesk})` : ''}
          </div>
          <div style="margin-bottom: 2px;"><strong>Local:</strong> ${item.solic_nome || '-'}</div>
          <div style="margin-bottom: 2px;"><strong>Projeto:</strong> ${item.solic_projeto || '-'}</div>
          <div style="margin-bottom: 4px;"><strong>Cidade/UF:</strong> ${item.solic_cidade || '-'}/${item.solic_uf || '-'}</div>
          <span style="
            display: inline-block;
            padding: 2px 8px;
            border-radius: 9999px;
            background: ${color}20;
            color: ${color};
            font-weight: 600;
            font-size: 11px;
          ">
            ${statusLabel}
          </span>
        </div>
      `;

      marker.bindPopup(popupHtml);

      if (onSelectOs) {
        marker.on('dblclick', () => onSelectOs(item.id));
      }

      marker.addTo(layer);
      validPoints.push([lat, lng]);
    });

    // Ajusta o zoom automaticamente quando houver filtro (ex: UF ou Município)
    if (validPoints.length > 0) {
      const bounds = L.latLngBounds(validPoints);
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
    } else {
      map.setView([-14.235, -51.9253], 4);
    }
  }, [solicitacoes, onSelectOs]);

  const totalComCoordenadas = solicitacoes.filter((s) => {
    const lat = Number(s.solic_latitude);
    const lng = Number(s.solic_longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0;
  }).length;

  return (
    <Card className="p-5 col-span-1 lg:col-span-2 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Mapa de Atendimentos (Brasil)
          </h2>
          <p className="text-xs text-muted-foreground">
            {totalComCoordenadas} de {solicitacoes.length} solicitações filtradas com coordenadas válidas
          </p>
        </div>

        {/* Legenda de cores */}
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {[
            { label: 'Concluído', color: STATUS_COLORS.concluido },
            { label: 'Improdutivo', color: STATUS_COLORS.improdutivo },
            { label: 'Pendente', color: STATUS_COLORS.pendente },
            { label: 'Agendado', color: STATUS_COLORS.agendado },
            { label: 'Aguardando Claro', color: STATUS_COLORS.aguardando_claro },
          ].map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </span>
          ))}
        </div>
      </div>

      <div
        ref={mapContainerRef}
        className="w-full h-[420px] rounded-lg border border-border overflow-hidden z-0"
      />
    </Card>
  );
};

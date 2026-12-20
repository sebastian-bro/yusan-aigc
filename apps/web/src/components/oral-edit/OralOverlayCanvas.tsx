// Live preview renderer for all 6 programmatic oral-edit overlay kinds across 5 styles and 4 placements.
import type { OralEditOverlay, OralEditStyle, OralLayoutMode } from '@yusan/shared';
import { ArrowRight, Check, Quote, X } from 'lucide-react';
import { Badge } from '../ui/Badge';

const STYLE_CARD_CLASS: Record<OralEditStyle, string> = {
  TECH_DARK: 'bg-stage/95 text-stage-fg border-primary/50 shadow-card',
  BUSINESS_GOLD: 'bg-stage/95 text-stage-fg border-warning/60 shadow-card',
  CLEAN_LIGHT: 'bg-surface/95 text-text-primary border-border-strong shadow-card',
  WHITEBOARD: 'bg-surface/95 text-text-primary border-dashed border-2 border-primary/60 shadow-card',
  VIBRANT_POP: 'bg-primary text-primary-fg border-primary-fg/30 shadow-card',
};

const PLACEMENT_CLASS: Record<OralLayoutMode, string> = {
  TOP_CARD: 'inset-x-3 top-3',
  BOTTOM_CARD: 'inset-x-3 bottom-16',
  RIGHT_PANEL: 'right-3 top-1/2 -translate-y-1/2 w-[56%] max-w-[260px]',
  FULL_CUTAWAY: 'inset-3 flex flex-col justify-center',
};

function CodeOverlayBody({ overlay }: { overlay: OralEditOverlay }) {
  const lines = overlay.codeLines ?? [];
  const highlights = new Set(overlay.highlightLines ?? []);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-current/15">
        <div className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-danger/80" />
          <span className="h-2 w-2 rounded-full bg-warning/80" />
          <span className="h-2 w-2 rounded-full bg-success/80" />
        </div>
        {overlay.language && <span className="text-[10px] font-mono opacity-75 uppercase">{overlay.language}</span>}
      </div>
      <div className="font-mono text-[10px] leading-relaxed space-y-0.5 overflow-x-auto">
        {lines.map((line, idx) => {
          const lineNo = idx + 1;
          const active = highlights.has(lineNo);
          return (
            <div key={lineNo} className={`flex items-start gap-2 px-1.5 py-0.5 rounded ${active ? 'bg-primary/25 ring-1 ring-primary/50 font-semibold' : ''}`}>
              <span className="opacity-50 select-none w-3 text-right shrink-0">{lineNo}</span>
              <span className="whitespace-pre-wrap break-all">{line}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DiagramMetricBody({ overlay }: { overlay: OralEditOverlay }) {
  if (overlay.kind === 'FLOW_DIAGRAM') {
    const nodes = overlay.nodes ?? [];
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {nodes.map((node, idx) => (
          <div key={`${node.label}-${idx}`} className="inline-flex items-center gap-1.5">
            <div className="px-2.5 py-1.5 rounded-lg border border-current/20 bg-current/5">
              <div className="text-[11px] font-semibold leading-tight">{node.label}</div>
              {node.sub && <div className="text-[9px] opacity-75 mt-0.5">{node.sub}</div>}
            </div>
            {idx < nodes.length - 1 && <ArrowRight className="h-3 w-3 opacity-65 shrink-0" />}
          </div>
        ))}
      </div>
    );
  }
  const metrics = overlay.metrics ?? [];
  return (
    <div className="grid grid-cols-2 gap-2">
      {metrics.map((m, idx) => (
        <div key={`${m.label}-${idx}`} className="p-2 rounded-lg border border-current/15 bg-current/5 space-y-1">
          <div className="text-[10px] opacity-75 truncate">{m.label}</div>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-sm font-bold font-mono">{m.value}</span>
            {m.delta && <span className="text-[10px] font-semibold opacity-90">{m.delta}</span>}
          </div>
          <div className="h-1 rounded-full bg-current/15 overflow-hidden">
            <div className="h-full w-3/4 bg-primary rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function BulletsQuoteBody({ overlay }: { overlay: OralEditOverlay }) {
  if (overlay.kind === 'QUOTE_CALLOUT') {
    return (
      <div className="border-l-2 border-primary pl-2.5 space-y-1">
        <Quote className="h-3.5 w-3.5 opacity-70" />
        <p className="text-xs font-semibold leading-relaxed">{overlay.quote || overlay.title}</p>
        {overlay.caption && <p className="text-[10px] opacity-75">{overlay.caption}</p>}
      </div>
    );
  }
  const bullets = overlay.bullets ?? [];
  return (
    <div className={overlay.kind === 'COMPARISON' ? 'grid grid-cols-2 gap-1.5' : 'space-y-1'}>
      {bullets.map((b, idx) => (
        <div key={`${b.text}-${idx}`} className="flex items-start gap-1.5 text-[11px] leading-snug p-1.5 rounded-lg bg-current/5 border border-current/10">
          {b.tone === 'negative' ? (
            <X className="h-3.5 w-3.5 text-danger shrink-0 mt-0.5" />
          ) : (
            <Check className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${b.tone === 'positive' ? 'text-success' : 'opacity-70'}`} />
          )}
          <span className="min-w-0 break-words">{b.text}</span>
        </div>
      ))}
    </div>
  );
}

export function OralOverlayCanvas({
  overlay,
  visualStyle,
}: {
  overlay: OralEditOverlay | null;
  visualStyle: OralEditStyle;
}) {
  if (!overlay) return null;
  const styleCls = STYLE_CARD_CLASS[visualStyle];
  const posCls = PLACEMENT_CLASS[overlay.placement];

  return (
    <div className={`absolute z-20 pointer-events-none ${posCls}`}>
      <div className={`rounded-2xl border p-3 space-y-2 backdrop-blur-md transition-all ${styleCls}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold truncate">{overlay.title}</span>
          <Badge tone="primary">{overlay.kind}</Badge>
        </div>
        {overlay.kind === 'CODE_BLOCK' && <CodeOverlayBody overlay={overlay} />}
        {(overlay.kind === 'FLOW_DIAGRAM' || overlay.kind === 'METRIC_CARD') && <DiagramMetricBody overlay={overlay} />}
        {(overlay.kind === 'COMPARISON' || overlay.kind === 'BULLET_LIST' || overlay.kind === 'QUOTE_CALLOUT') && (
          <BulletsQuoteBody overlay={overlay} />
        )}
        {overlay.caption && overlay.kind !== 'QUOTE_CALLOUT' && (
          <div className="text-[10px] opacity-75 pt-1 border-t border-current/10 truncate">{overlay.caption}</div>
        )}
      </div>
    </div>
  );
}

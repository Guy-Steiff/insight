// app/components/pvcjs/LiveVariabilityChart.tsx
'use client';

import { useEffect, useRef, useMemo, useState, useCallback } from 'react';
import { DataPoint, Statistics } from './dataEngine';
import { buildChartColumns, drawVariabilityChart } from '@/app/lib/variabilityChart';
import type { ColorScheme, RenderedPoint } from '@/app/lib/variabilityChart';
export type { ColorScheme } from '@/app/lib/variabilityChart';

interface TooltipState {
  visible: boolean;
  x: number;        // CSS px relative to container
  y: number;
  point: DataPoint | null;
  path: string[];
  rowIndex: number;
}

interface LiveVariabilityChartProps {
  data: DataPoint[];
  yVariable: string;
  xVariables: string[];
  statistics: Statistics;
  legendVariable?: string;
  colorScheme?: ColorScheme;
  reverseColor?: boolean;
  showJitter?: boolean;
  showBoxPlots?: boolean;
  denseVars?: string[];
  maxBuckets?: number;
  quantizeLegend?: boolean;
  legendQuantizeSteps?: number;
  showCliCommand?: boolean;
  sourceFileName?: string;
}

function ExportIcon({ format }: { format: 'SVG' | 'PNG' | 'CSV' }) {
  return (
    <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none">
      <path d="M7 2.5h15l7 7v24H7z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M22 2.5v7h7M18 11v9m-3-3 3 3 3-3m-7 5h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <text x="18" y="30" textAnchor="middle" fill="currentColor" fontSize="6.5" fontWeight="bold" fontFamily="sans-serif">{format}</text>
    </svg>
  );
}

const formatTooltipValue = (value: unknown): string => {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  const numericValue = Number(value);

  if (Number.isFinite(numericValue)) {
    return numericValue.toFixed(4);
  }

  return String(value);
};

export default function LiveVariabilityChart({
  data,
  yVariable,
  xVariables,
  statistics,
  legendVariable,
  colorScheme = 'blue-green-red',
  reverseColor = false,
  showJitter = true,
  showBoxPlots = true,
  denseVars = [],
  maxBuckets = 10,
  quantizeLegend = true,
  legendQuantizeSteps = 5,
  showCliCommand = false,
  sourceFileName,
}: LiveVariabilityChartProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const renderedPointsRef = useRef<RenderedPoint[]>([]);
  // Per-level font size overrides (user-adjusted via scroll wheel)
  const fontSizeOverridesRef = useRef<Map<number, number>>(new Map());
  // Last computed levelY so wheel handler can hit-test which level mouse is over
  const levelYRef = useRef<number[]>([]);
  const levelHRef = useRef<number[]>([]);
  // Trigger re-render when font size overrides change
  const [renderTick, setRenderTick] = useState(0);
  const [exportError, setExportError] = useState('');
  const [tooltip, setTooltip] = useState<TooltipState>({
    visible: false, x: 0, y: 0, point: null, path: [], rowIndex: -1,
  });

  const columns = useMemo(
    () => buildChartColumns(data, xVariables, denseVars, maxBuckets),
    [data, xVariables, denseVars, maxBuckets],
  );

  // Reset overrides when variable list changes
  const prevXVarsRef = useRef<string[]>([]);
  if (prevXVarsRef.current.join(',') !== xVariables.join(',')) {
    prevXVarsRef.current = xVariables;
    fontSizeOverridesRef.current = new Map();
  }

  // Build a stable per-row index map once when data changes.
  // This survives JSON.parse (session restore) since we key by content+position.
  const rowIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    data.forEach((p, i) => {
      // Use ALL field values + position as key — collision-proof even for duplicate rows
      const key = i + '|' + Object.values(p).join('|');
      m.set(key, i);
    });
    return m;
  }, [data]);

  // Stable jitter per row — keyed by content+index string, never collides
  const jitterRef = useRef<Map<number, number>>(new Map());

  // When data changes entirely (new file), clear old jitter values
  const prevDataLenRef = useRef<number>(0);
  if (prevDataLenRef.current !== data.length) {
    prevDataLenRef.current = data.length;
    jitterRef.current.clear();
  }

  const makeJitterKey = (point: DataPoint, fallbackIdx: number): number => {
    const contentKey = fallbackIdx + '|' + Object.values(point).join('|');
    // find the row index from our stable map, fall back to fallbackIdx
    return rowIndexMap.get(contentKey) ?? fallbackIdx;
  };

  const drawChart = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    return drawVariabilityChart(ctx, {
      width, height, data, yVariable, xVariables, columns, legendVariable, colorScheme,
      reverseColor, showJitter, showBoxPlots, quantizeLegend,
      fontSizeOverrides: fontSizeOverridesRef.current, jitter: jitterRef.current, makeJitterKey,
    });
  }, [data, yVariable, xVariables, columns, legendVariable, colorScheme, reverseColor,
    showJitter, showBoxPlots, quantizeLegend, rowIndexMap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || columns.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { rendered, levelY, levelH } = drawChart(ctx, canvas.width, canvas.height);
    renderedPointsRef.current = rendered;
    levelYRef.current = levelY;
    levelHRef.current = levelH;
  }, [drawChart, columns, renderTick]);

  // ── Wheel handler — adjust font size of any hovered label row ──────────
  const handleWheel = useCallback((e: WheelEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleY = canvas.height / rect.height;
    const my = (e.clientY - rect.top) * scaleY;

    // Find which level row the mouse is over (works for both horizontal and vertical)
    const levelY = levelYRef.current;
    const levelH = levelHRef.current;
    let hitLevel = -1;
    for (let i = 0; i < levelY.length; i++) {
      const slotTop = levelY[i] - levelH[i] * 0.6;
      const slotBot = levelY[i] + levelH[i] * 0.6;
      if (my >= slotTop && my <= slotBot) { hitLevel = i; break; }
    }
    if (hitLevel < 0) return;

    e.preventDefault();
    e.stopPropagation();
    const DEFAULT = 13;
    const current = fontSizeOverridesRef.current.get(hitLevel) ?? DEFAULT;
    const delta = e.deltaY < 0 ? 1 : -1;
    const next = Math.max(7, Math.min(28, current + delta));
    fontSizeOverridesRef.current.set(hitLevel, next);
    setRenderTick(t => t + 1);
  }, []);

  // Attach as non-passive so preventDefault() works
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  // ── Hover handler ─────────────────────────────────────────────────────────
  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    // Scale mouse position from CSS pixels to canvas pixels
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    const HIT_RADIUS = 12; // canvas pixels
    let best: RenderedPoint | null = null;
    let bestDist = Infinity;

    for (const rp of renderedPointsRef.current) {
      const d = Math.sqrt((rp.cx - mx) ** 2 + (rp.cy - my) ** 2);
      if (d < HIT_RADIUS && d < bestDist) {
        bestDist = d;
        best = rp;
      }
    }

    if (best) {
      // Convert back to CSS px for tooltip positioning
      const cssx = best.cx / scaleX;
      const cssy = best.cy / scaleY;
      setTooltip({
        visible: true,
        x: cssx,
        y: cssy,
        point: best.point,
        path: best.path,
        rowIndex: best.rowIndex,
      });
    } else {
      setTooltip(t => ({ ...t, visible: false }));
    }
  }, []);

  const handleMouseLeave = useCallback(() => {
    setTooltip(t => ({ ...t, visible: false }));
  }, []);

  const download = (content: BlobPart, type: string, name: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadPng = async () => {
    try {
      const canvas = canvasRef.current;
      if (!canvas) throw new Error('Chart is not ready.');
      const image = document.createElement('canvas');
      image.width = canvas.width;
      image.height = canvas.height;
      const context = image.getContext('2d');
      if (!context) throw new Error('Unable to create PNG canvas.');
      context.fillStyle = '#111827';
      context.fillRect(0, 0, image.width, image.height);
      context.drawImage(canvas, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        image.toBlob(result => result ? resolve(result) : reject(new Error('Unable to export PNG.')), 'image/png');
      });
      download(blob, 'image/png', 'insight-chart.png');
      setExportError('');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Unable to export PNG.');
    }
  };

  const downloadSvg = async () => {
    try {
      const canvas = canvasRef.current;
      const context = canvas?.getContext('2d');
      if (!canvas || !context) throw new Error('Chart is not ready.');
      const { Context } = await import('svgcanvas');
      const svgContext = new Context({ width: canvas.width, height: canvas.height, ctx: context });
      drawChart(svgContext, canvas.width, canvas.height);
      const svg = svgContext.getSvg().cloneNode(true) as SVGElement;
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      background.setAttribute('width', '100%');
      background.setAttribute('height', '100%');
      background.setAttribute('fill', '#111827');
      svg.insertBefore(background, svg.firstChild);
      download(new XMLSerializer().serializeToString(svg), 'image/svg+xml', 'insight-chart.svg');
      setExportError('');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Unable to export SVG.');
    }
  };

  const downloadCsv = () => {
    try {
      const headers = [...new Set([...xVariables, yVariable, ...(legendVariable ? [legendVariable] : [])])];
      const escapeCsv = (value: string | number | undefined) => {
        const text = String(value ?? '');
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      };
      const rows = columns.flatMap(column => column.points);
      const csv = [headers.map(escapeCsv).join(','), ...rows.map(row => headers.map(h => escapeCsv(row[h])).join(','))].join('\r\n') + '\r\n';
      download(csv, 'text/csv;charset=utf-8', 'insight-chart.csv');
      setExportError('');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Unable to export CSV.');
    }
  };

  const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
  const cliParameters: [string, string][] = [
    ['y', yVariable],
    ['x', JSON.stringify(xVariables)],
    ['dense', JSON.stringify(xVariables.filter(variable => denseVars.includes(variable)))],
    ['color', colorScheme],
    ['jitter', String(showJitter)],
    ['boxplots', String(showBoxPlots)],
    ['quantize', String(quantizeLegend)],
    ['reverse', String(reverseColor)],
    ['fontSizes', JSON.stringify(xVariables.map((_, index) => fontSizeOverridesRef.current.get(index) ?? 13))],
  ];
  if (legendVariable) cliParameters.push(['legend', legendVariable]);
  const cliCommand = sourceFileName
    ? `node insight_cli.mjs -i ${shellQuote(sourceFileName)} ${cliParameters.map(([key, value]) => `-p ${shellQuote(`${key}=${value}`)}`).join(' ')} insight-cli-chart.svg`
    : null;

  if (columns.length === 0) {
    return (
      <div className="text-gray-500 text-center py-12">
        Select at least one X variable to display distribution chart
      </div>
    );
  }

  return (
    <div ref={containerRef} className="w-full relative">
      <div className="mb-3 flex flex-wrap gap-2">
        <button type="button" onClick={downloadSvg} aria-label="Download SVG" title="Download SVG" className="rounded border border-gray-600 p-1 text-gray-200 hover:bg-gray-700">
          <ExportIcon format="SVG" />
        </button>
        <button type="button" onClick={downloadPng} aria-label="Download PNG" title="Download PNG" className="rounded border border-gray-600 p-1 text-gray-200 hover:bg-gray-700">
          <ExportIcon format="PNG" />
        </button>
        <button type="button" onClick={downloadCsv} aria-label="Download CSV" title="Download CSV" className="rounded border border-gray-600 p-1 text-gray-200 hover:bg-gray-700">
          <ExportIcon format="CSV" />
        </button>
      </div>
      {exportError && <p role="alert" className="mb-3 text-sm text-red-400">{exportError}</p>}
      <canvas
        ref={canvasRef}
        width={968}
        height={580}
        className="w-full h-auto border border-gray-700 rounded bg-gray-900 cursor-crosshair"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      />

      {/* Floating tooltip */}
      {tooltip.visible && tooltip.point && (
        <div
          className="absolute z-20 pointer-events-none bg-gray-900/95 border border-gray-600 rounded-lg shadow-xl px-3 py-2 text-xs min-w-[160px]"
          style={{
            left: tooltip.x + 12,
            top: tooltip.y - 10,
            transform: tooltip.x > containerRef.current!.clientWidth - 180
              ? 'translateX(-110%)'
              : undefined,
          }}
        >
          <div className="text-indigo-300 font-semibold mb-1">
            {yVariable}: <span className="text-white">{formatTooltipValue(tooltip.point![yVariable])}</span>
          </div>
          <div className="border-t border-gray-700 my-1" />
          {xVariables.map((xv, i) => (
            <div key={xv} className="flex justify-between gap-3 text-gray-400">
              <span>{xv}:</span>
              <span className="text-gray-200">{String(tooltip.path[i] ?? tooltip.point?.[xv])}</span>
            </div>
          ))}
          <div className="border-t border-gray-700 my-1" />
          <div className="text-gray-500">row #{tooltip.rowIndex + 1}</div>
        </div>
      )}

      <div className="mt-4 text-sm text-gray-400">
        <p>● Points show individual measurements with horizontal jitter for visibility</p>
        <p>● Green boxes show quartiles (Q1, median, Q3) and whiskers extend to min/max</p>
        <p>● Scroll wheel over an axis label row to adjust its font size</p>
      </div>
      {showCliCommand && (
        <details className="mt-4 text-sm text-gray-400">
          <summary className="cursor-pointer">CLI command for this chart</summary>
          <p className="mt-2">Browsers provide only the filename. Update the -i path if the file is not in the project directory.</p>
          <p className="mt-1">The CLI plots the original file and does not apply GUI value filters.</p>
          {cliCommand ? (
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded bg-gray-950 p-3 text-xs text-gray-300">{cliCommand}</pre>
          ) : (
            <p className="mt-2">Upload a file to generate the command.</p>
          )}
        </details>
      )}
    </div>
  );
}


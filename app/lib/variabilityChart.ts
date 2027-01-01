import type { DataPoint } from '../components/pvcjs/dataEngine';

export type ColorScheme = 'blue-green-red' | 'cool-warm' | 'viridis' | 'plasma';

const COLOR_SCHEMES: Record<ColorScheme, [string, string, string]> = {
  'blue-green-red': ['#3B82F6', '#10B981', '#EF4444'],
  'cool-warm':      ['#60A5FA', '#A78BFA', '#F87171'],
  'viridis':        ['#440154', '#21908C', '#FDE725'],
  'plasma':         ['#0D0887', '#CC4678', '#F0F921'],
};

/** Interpolate between 3 stops: t in [0,1]. Handles any number of values cleanly. */
function interpolateColor(stops: [string, string, string], t: number): string {
  // Clamp t to [0,1] to guard against floating point edge cases
  const tc = Math.max(0, Math.min(1, t));

  const hexParts = (c: string) => [
    parseInt(c.slice(1, 3), 16),
    parseInt(c.slice(3, 5), 16),
    parseInt(c.slice(5, 7), 16),
  ];
  const lerp = (a: number, b: number, f: number) => Math.round(a + (b - a) * f);
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');

  const [c0, c1, c2] = stops.map(hexParts);
  let r, g, b;
  if (tc <= 0.5) {
    const f = tc / 0.5;
    r = lerp(c0[0], c1[0], f);
    g = lerp(c0[1], c1[1], f);
    b = lerp(c0[2], c1[2], f);
  } else {
    const f = (tc - 0.5) / 0.5;
    r = lerp(c1[0], c2[0], f);
    g = lerp(c1[1], c2[1], f);
    b = lerp(c1[2], c2[2], f);
  }
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ─────────────────────────────────────────────────────────────────────────────

export interface RenderedPoint {
  cx: number;       // canvas pixel x (before CSS scaling)
  cy: number;       // canvas pixel y
  point: DataPoint;
  path: string[];   // x-variable values for this column
  rowIndex: number; // original index in data[]
}

export function buildChartColumns(
  data: DataPoint[], xVariables: string[], denseVars: string[], maxBuckets = 10,
): Array<{ path: string[]; points: DataPoint[] }> {
  const groupedData = (() => {
    if (xVariables.length === 0) return null;

    // Pre-compute bin count for each dense numeric X variable.
    //
    // Two factors multiply together:
    //
    // 1) DENSITY factor — aggressive inverse of unique count:
    //    uniqueCount  30 →  8 buckets
    //    uniqueCount  60 →  6
    //    uniqueCount 150 →  4
    //    uniqueCount 300 →  3
    //    uniqueCount 600+ →  2
    //    Formula: clamp( floor( 200 / uniqueCount^0.75 ), 2, maxBuckets )
    //
    // 2) HIERARCHY factor — the deeper a variable sits in the axis stack,
    //    the more columns already exist from outer levels. Each outer level
    //    multiplies the column count by its own unique/bucket count.
    //    We estimate the "current column multiplier" as the product of bucket
    //    counts of all variables above this one (index 0 = outermost = lowest
    //    multiplier penalty; last index = innermost = highest penalty).
    //    Budget = TARGET_MAX_COLS / currentMultiplier, clamped to [2, maxBuckets].
    //
    // Final buckets = min(densityBuckets, hierarchyBudget)

    const TARGET_MAX_COLS = 20; // we never want more than ~20 leaf columns total

    // First pass: compute density-only bucket count per variable
    const densityBuckets: Record<string, number> = {};
    const binEdges: Record<string, number[]> = {};

    for (const varName of xVariables) {
      if (!denseVars.includes(varName)) continue;
      const numVals = data.map(p => Number(p[varName])).filter(v => !isNaN(v));
      if (numVals.length === 0) continue;
      const uniqueCount = new Set(numVals).size;
      // Aggressive decay: 200 / n^0.75
      const db = Math.max(2, Math.min(maxBuckets, Math.floor(200 / Math.pow(uniqueCount, 0.75))));
      densityBuckets[varName] = db;
    }

    // Second pass: walk the variable list left→right (outer→inner),
    // track the running column multiplier, and tighten the budget for each level.
    let runningMultiplier = 1;
    for (let vi = 0; vi < xVariables.length; vi++) {
      const varName = xVariables[vi];

      if (denseVars.includes(varName)) {
        // Hierarchy budget for this level
        const hierarchyBudget = Math.max(2, Math.floor(TARGET_MAX_COLS / runningMultiplier));
        const finalBuckets = Math.min(densityBuckets[varName] ?? maxBuckets, hierarchyBudget);

        const numVals = data.map(p => Number(p[varName])).filter(v => !isNaN(v));
        const min = Math.min(...numVals);
        const max = Math.max(...numVals);
        if (min < max) {
          const step = (max - min) / finalBuckets;
          binEdges[varName] = Array.from({ length: finalBuckets + 1 }, (_, i) => min + i * step);
          runningMultiplier *= finalBuckets;
        }
      } else {
        // Non-dense variable: multiplier grows by its own unique count
        const uniqueCount = new Set(data.map(p => String(p[varName]))).size;
        runningMultiplier *= uniqueCount;
      }
    }

    // Given a dense variable and a value, return its bin label
    const getBinLabel = (varName: string, rawVal: string): string => {
      const edges = binEdges[varName];
      if (!edges) return rawVal;
      const v = Number(rawVal);
      if (isNaN(v)) return rawVal;
      const nBuckets = edges.length - 1;
      let idx = Math.floor((v - edges[0]) / (edges[1] - edges[0]));
      idx = Math.max(0, Math.min(nBuckets - 1, idx));
      const lo = edges[idx];
      const hi = edges[idx + 1];
      const fmt = (n: number) => parseFloat(n.toPrecision(3)).toString();
      return `[${fmt(lo)}, ${fmt(hi)})`;
    };

    // Build a tree structure where each level represents one X variable
    const buildHierarchy = (points: DataPoint[], varIndex: number): any => {
      if (varIndex >= xVariables.length) {
        return points; // Leaf node: actual data points
      }

      const varName = xVariables[varIndex];
      const isDense = denseVars.includes(varName);
      const grouped: { [key: string]: any } = {};

      points.forEach(point => {
        const rawVal = String(point[varName]);
        const key = isDense ? getBinLabel(varName, rawVal) : rawVal;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(point);
      });

      // Sort keys: for binned dense vars, sort by the lower bound numerically;
      // for regular vars, sort numerically if possible, else alphabetically
      const result: { [key: string]: any } = {};
      const sortedKeys = Object.keys(grouped).sort((a, b) => {
        if (isDense) {
          // Extract lower bound from "[lo, hi)" format
          const loA = parseFloat(a.slice(1));
          const loB = parseFloat(b.slice(1));
          if (!isNaN(loA) && !isNaN(loB)) return loA - loB;
        }
        const na = Number(a), nb = Number(b);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        return a.localeCompare(b);
      });
      sortedKeys.forEach(value => {
        result[value] = buildHierarchy(grouped[value], varIndex + 1);
      });

      return result;
    };

    return buildHierarchy(data, 0);
  })();

  // Flatten hierarchy into columns with path information
  return (() => {
    if (!groupedData) return [];

    const cols: Array<{ path: string[]; points: DataPoint[] }> = [];

    const traverse = (node: any, level: number, path: string[]) => {
      if (Array.isArray(node)) {
        // Leaf: actual data points
        cols.push({ path: [...path], points: node });
      } else {
        // Branch: recurse into children — sort numerically if possible, else alphabetically
        const sortedKeys = Object.keys(node).sort((a, b) => {
          const na = Number(a), nb = Number(b);
          if (!isNaN(na) && !isNaN(nb)) return na - nb;
          return a.localeCompare(b);
        });
        sortedKeys.forEach(key => {
          traverse(node[key], level + 1, [...path, key]);
        });
      }
    };

    traverse(groupedData, 0, []);
    return cols;
  })();

}

export function drawVariabilityChart(
  ctx: CanvasRenderingContext2D,
  options: {
    width: number; height: number; data: DataPoint[]; yVariable: string; xVariables: string[];
    columns: Array<{ path: string[]; points: DataPoint[] }>; legendVariable?: string;
    colorScheme: ColorScheme; reverseColor: boolean; showJitter: boolean; showBoxPlots: boolean;
    quantizeLegend: boolean; fontSizeOverrides: Map<number, number>; jitter: Map<number, number>;
    makeJitterKey: (point: DataPoint, fallbackIdx: number) => number;
  },
): { rendered: RenderedPoint[]; levelY: number[]; levelH: number[] } {
  const { width, height, data, yVariable, xVariables, columns, legendVariable, colorScheme,
    reverseColor, showJitter, showBoxPlots, quantizeLegend, fontSizeOverrides, jitter, makeJitterKey } = options;
    const numLevels = xVariables.length;

    // ── Label constants ────────────────────────────────────────────────────
    const LABEL_FONT = '16px sans-serif';
    const VAR_NAME_FONT = 'bold 15px sans-serif';
    const ROW_HEIGHT = 28;
    const ROW_PADDING = 8;
    const MAX_LABEL_CHARS = 20;
    const truncate = (s: string) =>
      s.length > MAX_LABEL_CHARS ? s.substring(0, MAX_LABEL_CHARS - 2) + '..' : s;

    // Measure left margin from variable name labels
    ctx.font = VAR_NAME_FONT;
    const VAR_LABEL_PAD = 8;
    const leftMargin = Math.max(
      60,
      ...xVariables.map(v => ctx.measureText(v + ':').width + VAR_LABEL_PAD + 4)
    );

    const colWidth = (width - leftMargin - 20) / columns.length;

    // ── Legend color map ───────────────────────────────────────────────────
    const stops = COLOR_SCHEMES[colorScheme] ?? COLOR_SCHEMES['blue-green-red'];
    const effectiveStops: [string, string, string] = reverseColor
      ? [stops[2], stops[1], stops[0]]
      : stops;
    let legendColorMap: Map<string, string> = new Map();
    let legendValues: string[] = [];
    // For quantized numeric legends: maps each raw string value → band label
    let rawToBand: Map<string, string> | null = null;

    if (legendVariable && data.length > 0) {
      const rawVals = data.map(p => p[legendVariable]);
      const allNum = rawVals.every(v => !isNaN(Number(v)));

      if (allNum && quantizeLegend) {
        // ── Quantized numeric legend ──────────────────────────────────────
        // 5 anchor points: min, Q25, median, Q75, max — each rounded to the
        // nearest multiple of 5 (or nearest integer if range < 10).
        const numVals = rawVals.map(Number).sort((a, b) => a - b);
        const n = numVals.length;
        const quantile = (q: number) => numVals[Math.round(q * (n - 1))];

        const range = quantile(1) - quantile(0);
        // Round to nearest multiple of: 5 if range≥10, 1 if range≥1, else keep raw
        const roundStep = range >= 10 ? 5 : range >= 1 ? 1 : 0;
        const snap = (v: number) =>
          roundStep > 0 ? Math.round(v / roundStep) * roundStep : parseFloat(v.toPrecision(3));

        const anchors = [
          snap(quantile(0)),       // min   — rounded
          quantile(0.125),         // Q12.5 — raw (in-between)
          snap(quantile(0.25)),    // Q25   — rounded
          snap(quantile(0.5)),     // median — rounded
          snap(quantile(0.75)),    // Q75   — rounded
          quantile(0.875),         // Q87.5 — raw (in-between)
          snap(quantile(1)),       // max   — rounded
        ];
        // Deduplicate while preserving order
        const uniqueAnchors = anchors.filter((v, i, a) => a.indexOf(v) === i);

        const fmt = (v: number) => String(v);
        legendValues = uniqueAnchors.map(fmt);
        uniqueAnchors.forEach((anchor, i) => {
          const t = uniqueAnchors.length <= 1 ? 0.5 : i / (uniqueAnchors.length - 1);
          legendColorMap.set(fmt(anchor), interpolateColor(effectiveStops, t));
        });

        // Map each raw value → nearest anchor label
        rawToBand = new Map<string, string>();
        rawVals.forEach(rv => {
          const v = Number(rv);
          let nearest = uniqueAnchors[0];
          let bestDist = Math.abs(v - nearest);
          for (const a of uniqueAnchors) {
            const d = Math.abs(v - a);
            if (d < bestDist) { bestDist = d; nearest = a; }
          }
          rawToBand!.set(String(rv), fmt(nearest));
        });
      } else {
        // ── Raw (unquantized) legend ──────────────────────────────────────
        const sorted = [...new Set(rawVals.map(String))].sort((a, b) =>
          allNum ? Number(a) - Number(b) : a.localeCompare(b)
        );
        legendValues = sorted;
        sorted.forEach((val, i) => {
          const t = sorted.length <= 1 ? 0.5 : i / (sorted.length - 1);
          legendColorMap.set(val, interpolateColor(effectiveStops, t));
        });
      }
    }

    const pointColor = (point: DataPoint): string => {
      if (!legendVariable || legendColorMap.size === 0) return '#6366F1';
      const raw = String(point[legendVariable]);
      const key = rawToBand ? (rawToBand.get(raw) ?? raw) : raw;
      return legendColorMap.get(key) ?? '#6366F1';
    };

    // ── Pass 0: measure which levels need vertical labels ─────────────────
    ctx.font = LABEL_FONT;
    const needsVertical: boolean[] = new Array(numLevels).fill(false);
    const DEFAULT_FONT_SIZE = 13;
    const levelFontSize: number[] = new Array(numLevels).fill(DEFAULT_FONT_SIZE);

    for (let level = 0; level < numLevels; level++) {
      // Exception: if every unique label at this level is a single character,
      // never rotate — single chars read fine horizontally and look worse rotated.
      const uniqueLabelsAtLevel = [...new Set(columns.map(c => String(c.path[level] ?? '')))];
      if (uniqueLabelsAtLevel.every(s => s.length <= 1)) continue; // leave needsVertical[level] = false

      ctx.font = LABEL_FONT; // always measure at default font first
      let cur: string | null = null;
      let spanStart = 0;
      for (let ci = 0; ci <= columns.length; ci++) {
        const val = ci < columns.length ? columns[ci].path[level] : null;
        if (val !== cur) {
          if (cur !== null) {
            const spanPx = colWidth * (ci - spanStart);
            const display = truncate(String(cur));
            const textPx = ctx.measureText(display).width + ROW_PADDING;
            if (textPx > spanPx) needsVertical[level] = true;
          }
          cur = val;
          spanStart = ci;
        }
      }

      // Use user override if set, else DEFAULT_FONT_SIZE — no auto-shrinking
      if (needsVertical[level]) {
        levelFontSize[level] = fontSizeOverrides.get(level) ?? DEFAULT_FONT_SIZE;
      }
      // else: not vertical, stays at DEFAULT_FONT_SIZE
    }

    // ── Compute slot height per level ──────────────────────────────────────
    // Each vertical level's slot = longest label width at its own font size + padding.
    // Horizontal levels get ROW_HEIGHT.
    const levelMaxLabelPx: number[] = new Array(numLevels).fill(0);
    for (let level = 0; level < numLevels; level++) {
      if (!needsVertical[level]) continue;
      ctx.font = `${levelFontSize[level]}px sans-serif`; // use THIS level's font
      let cur: string | null = null;
      for (let ci = 0; ci <= columns.length; ci++) {
        const val = ci < columns.length ? columns[ci].path[level] : null;
        if (val !== cur) {
          if (cur !== null) {
            levelMaxLabelPx[level] = Math.max(
              levelMaxLabelPx[level],
              ctx.measureText(truncate(String(cur))).width
            );
          }
          cur = val;
        }
      }
    }
    ctx.font = LABEL_FONT; // reset after slot measurement

    const levelH: number[] = needsVertical.map((v, i) =>
      v ? levelMaxLabelPx[i] + 10 : ROW_HEIGHT
    );
    const totalLabelH = levelH.reduce((a, b) => a + b, 0) + 16;

    const bottomMargin = totalLabelH + 10;

    const levelY: number[] = new Array(numLevels).fill(0);
    const axisY = height - bottomMargin;
    let rowTop = axisY + 10;
    for (let i = numLevels - 1; i >= 0; i--) {
      levelY[i] = rowTop + levelH[i] * 0.55;
      rowTop += levelH[i];
    }
    // Save for wheel handler


    // ── Draw everything in one clean pass ─────────────────────────────────
    ctx.clearRect(0, 0, width, height);

    // Y range — guard against single-point (yMin === yMax) by using a fixed
    // ±10% padding around the value, or ±1 if the value is zero.
    const allYValues = columns.flatMap(col => col.points.map(p => p[yVariable] as number));
    const yMin = Math.min(...allYValues);
    const yMax = Math.max(...allYValues);
    const yRange = yMax - yMin;
    const padding = yRange > 0 ? yRange * 0.1 : Math.max(Math.abs(yMax) * 0.1, 1);

    const toY = (val: number) =>
      axisY - ((val - (yMin - padding)) / (yMax - yMin + 2 * padding)) * (axisY - 20);

    // Axes
    ctx.strokeStyle = '#4B5563';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftMargin, 20);
    ctx.lineTo(leftMargin, axisY);
    ctx.lineTo(width - 20, axisY);
    ctx.stroke();

    // Y-axis labels and grid
    ctx.fillStyle = '#9CA3AF';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 5; i++) {
      const value = yMin - padding + (yMax - yMin + 2 * padding) * (1 - i / 5);
      const y = 20 + (axisY - 20) * (i / 5);
      ctx.fillText(value.toFixed(1), leftMargin - 8, y + 4);
      ctx.strokeStyle = '#374151';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(leftMargin, y);
      ctx.lineTo(width - 20, y);
      ctx.stroke();
    }

    // Data points + box plots — capture rendered positions
    const rendered: RenderedPoint[] = [];

    columns.forEach((col, colIdx) => {
      const xCenter = leftMargin + colWidth * (colIdx + 0.5);

      col.points.forEach((point, localIdx) => {
        const yVal = point[yVariable] as number;
        const yPos = toY(yVal);

        const rowIdx = makeJitterKey(point, localIdx);
        if (!jitter.has(rowIdx)) {
          jitter.set(rowIdx, Math.random() - 0.5);
        }
        const jitterFraction = jitter.get(rowIdx)!;
        // jitterScale depends only on leaf column count — more columns = narrower
        // columns = less swing needed. Decays with sqrt(columns.length).
        // cols:  1→0.50  4→0.25  9→0.17  16→0.13  25→0.10
        const jitterScale = 0.5 / Math.cbrt(Math.max(1, columns.length));
        const xJitter = showJitter ? jitterFraction * colWidth * jitterScale : 0;
        // No boundary clamping — let jitter extend naturally
        const cx = xCenter + xJitter;

        ctx.fillStyle = pointColor(point);
        ctx.beginPath();
        ctx.arc(cx, yPos, 4, 0, 2 * Math.PI);
        ctx.fill();

        rendered.push({ cx, cy: yPos, point, path: col.path, rowIndex: localIdx });
      });

      if (showBoxPlots) {
        const sorted = col.points.map(p => p[yVariable] as number).sort((a, b) => a - b);
        const q1 = sorted[Math.floor(sorted.length * 0.25)] || 0;
        const median = sorted[Math.floor(sorted.length * 0.5)] || 0;
        const q3 = sorted[Math.floor(sorted.length * 0.75)] || 0;
        const bMin = sorted[0] || 0;
        const bMax = sorted[sorted.length - 1] || 0;

        const boxW = colWidth * 0.3;
        const boxLeft = xCenter - boxW / 2;
        ctx.strokeStyle = '#10B981';
        ctx.fillStyle = 'rgba(16, 185, 129, 0.1)';
        ctx.lineWidth = 2;
        ctx.fillRect(boxLeft, toY(q3), boxW, toY(q1) - toY(q3));
        ctx.strokeRect(boxLeft, toY(q3), boxW, toY(q1) - toY(q3));

        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(boxLeft, toY(median)); ctx.lineTo(boxLeft + boxW, toY(median)); ctx.stroke();

        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xCenter, toY(q3)); ctx.lineTo(xCenter, toY(bMax));
        ctx.moveTo(xCenter, toY(q1)); ctx.lineTo(xCenter, toY(bMin));
        ctx.stroke();
      }
    });



    // ── Legend box (top-right) ─────────────────────────────────────────────
    if (legendVariable && legendValues.length > 0) {
      const SWATCH = 12;
      const LINE_H = 18;
      const PAD = 10;
      const legendW = 130;
      const legendH = PAD * 2 + LINE_H + legendValues.length * LINE_H;
      const lx = width - 20 - legendW;
      const ly = 24;

      // Background
      ctx.fillStyle = 'rgba(17,24,39,0.82)';
      ctx.strokeStyle = '#4B5563';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(lx, ly, legendW, legendH, 6);
      ctx.fill();
      ctx.stroke();

      // Title
      ctx.fillStyle = '#D1D5DB';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(legendVariable, lx + PAD, ly + PAD + 10);

      // Swatches
      legendValues.forEach((val, i) => {
        const iy = ly + PAD + LINE_H + i * LINE_H;
        ctx.fillStyle = legendColorMap.get(val) ?? '#6366F1';
        ctx.beginPath();
        ctx.roundRect(lx + PAD, iy + 2, SWATCH, SWATCH, 2);
        ctx.fill();
        ctx.fillStyle = '#9CA3AF';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(truncate(val), lx + PAD + SWATCH + 6, iy + 11);
      });
    }

    // ── Hierarchical x-axis labels ─────────────────────────────────────────
    for (let level = 0; level < numLevels; level++) {
      const yPos = levelY[level];
      const vertical = needsVertical[level];

      let cur: string | null = null;
      let spanStart = 0;

      for (let ci = 0; ci <= columns.length; ci++) {
        const val = ci < columns.length ? columns[ci].path[level] : null;
        if (val !== cur) {
          if (cur !== null) {
            const x0 = leftMargin + colWidth * spanStart;
            const x1 = leftMargin + colWidth * ci;
            const xc = (x0 + x1) / 2;
            const display = truncate(String(cur));

            ctx.fillStyle = '#9CA3AF';

            if (vertical) {
              ctx.save();
              ctx.translate(xc, levelY[level]);
              ctx.rotate(-Math.PI / 2);
              ctx.textAlign = 'center';
              ctx.font = `${levelFontSize[level]}px sans-serif`;
              ctx.fillText(display, 0, 4);
              ctx.restore();
            } else {
              ctx.textAlign = 'center';
              // Apply user font-size override for horizontal rows too
              const hSize = fontSizeOverrides.get(level) ?? DEFAULT_FONT_SIZE;
              ctx.font = `${hSize}px sans-serif`;
              ctx.fillText(display, xc, yPos);
              ctx.font = LABEL_FONT; // restore default after drawing
            }

            // Separator between groups.
            // For outer levels, retain the existing short axis separator.
            // For the lowest level, draw a separator only between adjacent
            // leaf groups that share the same parent hierarchy path.
            const isLeafLevel = level === numLevels - 1;

            const sameParentBranch =
              ci > 0 &&
              ci < columns.length &&
              columns[ci - 1].path.slice(0, -1).length ===
                columns[ci].path.slice(0, -1).length &&
              columns[ci - 1].path
                .slice(0, -1)
                .every(
                  (value, index) =>
                    value === columns[ci].path.slice(0, -1)[index]
                );

            const isRootBoundary =
              ci > 0 &&
              ci < columns.length &&
              columns[ci - 1].path[0] !== columns[ci].path[0];

            const shouldDrawSeparator =
              ci < columns.length &&
              (level < numLevels - 1 || (isLeafLevel && isRootBoundary));

            if (shouldDrawSeparator) {
              const separatorBottom = isLeafLevel
                ? axisY + 10 + levelH[level]
                : axisY + (numLevels - level) * 8;

              if (isLeafLevel) {
                // Full-height separator at highest-level hierarchy boundaries.
                ctx.strokeStyle = '#94A3B8';
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(x1, 20);
                ctx.lineTo(x1, axisY);
                ctx.stroke();
                ctx.setLineDash([]);
              } else {
                ctx.strokeStyle = '#555';
                ctx.lineWidth = 1;
                ctx.setLineDash([]);
                ctx.beginPath();
                ctx.moveTo(x1, axisY);
                ctx.lineTo(x1, separatorBottom);
                ctx.stroke();
              }
            }
          }
          cur = val;
          spanStart = ci;
        }
      }
    }

    // Variable name labels on left (one per level)
    ctx.fillStyle = '#A0A0A0';
    ctx.font = VAR_NAME_FONT;
    ctx.textAlign = 'right';
    for (let level = 0; level < numLevels; level++) {
      ctx.fillText(xVariables[level] + ':', leftMargin - VAR_LABEL_PAD, levelY[level]);
    }

    // Y-axis title — measure tick label width to avoid overlap
    ctx.font = '12px sans-serif';
    const sampleTickW = ctx.measureText(yMax.toFixed(1)).width;
    ctx.save();
    ctx.translate(leftMargin - sampleTickW - 20, (20 + axisY) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#D1D5DB';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(yVariable, 0, 0);
    ctx.restore();


    return { rendered, levelY, levelH };
}

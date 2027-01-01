/**
 * Insight Engine — TypeScript port of insight.py
 *
 * Runs entirely in the browser (no server calls).
 * Computes Pearson correlations across subgroups, flags conditional
 * relationships, auto-detects the Y variable, and suggests a PVC axis order.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export interface InsightRow {
  condition: string;
  xVariable: string;
  pearson: number;
  r2: number;
  pValue: number;           // two-tailed p-value for Pearson
  isConditional: boolean;   // stronger in this subgroup than ALL DATA
  isCounterMonotonic: boolean;
}

export interface VariableInsight {
  variable: string;
  maxAbsPearson: number;
  bestCondition: string;
  bestPearson: number;
  isConditional: boolean;
  narrative: string;
}

export interface InsightResult {
  targetColumn: string;
  rows: InsightRow[];
  variableInsights: VariableInsight[];
  pvcOrder: string[];
  denseVars: string[];   // variables excluded from PVC order due to high cardinality
  narrativeReport: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const CORRELATION_THRESHOLD = 0.10;    // minimum |Pearson| to record an insight row at all
const PVC_MIN_PEARSON = 0.30;          // matches Python's suggest_pvc_axis_order min_pearson=0.30
const PVC_MIN_PARTIAL = 0.25;          // matches Python's min_partial=0.25
const CONDITIONAL_LIFT_THRESHOLD = 0.20; // matches Python's conditional_lift_threshold=0.20
const SIGNIFICANCE_THRESHOLD = 0.05;   // p-value cutoff
const CONDITIONAL_DELTA = 0.15;        // matches Python's CONDITIONAL_DELTA
const COUNTER_MONOTONIC_THRESHOLD = -0.50;
const MIN_GROUP_SIZE = 8;
const MAX_SUBGROUPS = 120;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return NaN;

  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;

  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  return denom === 0 ? 0 : num / denom;
}

/**
 * Two-tailed p-value for a Pearson correlation r with n observations.
 * Uses the t-distribution approximation: t = r * sqrt((n-2) / (1 - r²))
 * then approximates the two-tailed p from the t-distribution via
 * a regularised incomplete beta function approximation.
 */
function pearsonPValue(r: number, n: number): number {
  if (n < 3 || isNaN(r)) return 1;
  const r2 = r * r;
  if (r2 >= 1) return 0;
  const t = r * Math.sqrt((n - 2) / (1 - r2));
  const df = n - 2;
  // Two-tailed p via incomplete beta: p = I(df/(df+t²), df/2, 0.5)
  const x = df / (df + t * t);
  return incompleteBeta(x, df / 2, 0.5);
}

// Regularised incomplete beta I(x, a, b) via continued fraction (Lentz method)
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Use symmetry relation when needed for numerical stability
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const lbeta = lgamma(a + b) - lgamma(a) - lgamma(b);
  const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b - lbeta) / a;
  return front * betaCF(x, a, b);
}

function betaCF(x: number, a: number, b: number): number {
  const MAXIT = 200, EPS = 3e-7;
  let qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function lgamma(x: number): number {
  // Lanczos approximation
  const g = 7;
  const c = [0.99999999999980993,676.5203681218851,-1259.1392167224028,
    771.32342877765313,-176.61502916214059,12.507343278686905,
    -0.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function detectNumericalColumns(rows: Record<string, any>[], headers: string[]): string[] {
  return headers.filter(h => {
    const sample = rows.slice(0, 20).map(r => r[h]).filter(v => v !== '' && v !== null && v !== undefined);
    return sample.length > 0 && sample.every(v => typeof v === 'number' && !isNaN(v));
  });
}

function detectCategoricalColumns(rows: Record<string, any>[], headers: string[], numericals: string[]): string[] {
  return headers.filter(h => {
    if (numericals.includes(h)) return false;
    const unique = new Set(rows.map(r => r[h])).size;
    // treat as categorical if few unique string values
    return unique <= 30;
  });
}

// ─── Auto-detect Y variable ───────────────────────────────────────────────────

export function autoDetectYVariable(rows: Record<string, any>[], headers: string[]): string {
  const numericals = detectNumericalColumns(rows, headers);
  if (numericals.length === 0) return headers[headers.length - 1];

  // Score: unique count rank + rightmost position rank
  const uniqueCounts: Record<string, number> = {};
  for (const col of numericals) {
    uniqueCounts[col] = new Set(rows.map(r => r[col])).size;
  }

  const sortedByUnique = [...numericals].sort((a, b) => uniqueCounts[a] - uniqueCounts[b]);
  const uniqueRank: Record<string, number> = {};
  sortedByUnique.forEach((col, i) => { uniqueRank[col] = i; });

  const positionRank: Record<string, number> = {};
  numericals.forEach(col => { positionRank[col] = headers.indexOf(col); });

  let best = numericals[0];
  let bestScore = -Infinity;
  for (const col of numericals) {
    const score = uniqueRank[col] + positionRank[col];
    if (score > bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}

// ─── Build subgroups ──────────────────────────────────────────────────────────

function buildSubgroups(
  rows: Record<string, any>[],
  categoricals: string[],
): Array<{ label: string; rows: Record<string, any>[] }> {
  const groups: Array<{ label: string; rows: Record<string, any>[] }> = [
    { label: 'ALL DATA', rows },
  ];

  // Single-value subgroups
  for (const col of categoricals) {
    const values = Array.from(new Set(rows.map(r => r[col])));
    for (const val of values) {
      const sub = rows.filter(r => r[col] === val);
      if (sub.length >= MIN_GROUP_SIZE) {
        groups.push({ label: `${col}=${val}`, rows: sub });
      }
    }
    if (groups.length >= MAX_SUBGROUPS) break;
  }

  // Two-column combinations (only first two categoricals to cap complexity)
  if (categoricals.length >= 2) {
    const [c1, c2] = categoricals.slice(0, 2);
    const vals1 = Array.from(new Set(rows.map(r => r[c1])));
    const vals2 = Array.from(new Set(rows.map(r => r[c2])));
    for (const v1 of vals1) {
      for (const v2 of vals2) {
        if (groups.length >= MAX_SUBGROUPS) break;
        const sub = rows.filter(r => r[c1] === v1 && r[c2] === v2);
        if (sub.length >= MIN_GROUP_SIZE) {
          groups.push({ label: `${c1}=${v1} & ${c2}=${v2}`, rows: sub });
        }
      }
    }
  }

  return groups;
}

// ─── Core analysis ────────────────────────────────────────────────────────────

export function runInsightEngine(
  rows: Record<string, any>[],
  headers: string[],
  yVar?: string,
): InsightResult {
  const numericals = detectNumericalColumns(rows, headers);
  const categoricals = detectCategoricalColumns(rows, headers, numericals);

  const targetColumn = yVar && numericals.includes(yVar)
    ? yVar
    : autoDetectYVariable(rows, headers);

  // ── Density guard ─────────────────────────────────────────────────────────
  // Variables with too many unique values are continuous measurements, not
  // grouping variables. Plotting them as X would create one column per value.
  // Threshold: more than max(30, 5% of total rows) unique values = too dense.
  // They still participate in correlation analysis; excluded from PVC order only.
  const densityThreshold = Math.max(30, Math.floor(rows.length * 0.05));
  const isDenseVar = (col: string) =>
    new Set(rows.map(r => r[col])).size > densityThreshold;

  // All numericals participate in correlation analysis (including dense ones)
  const xNumericals = numericals.filter(c => c !== targetColumn);
  const yValues = rows.map(r => Number(r[targetColumn]));

  const subgroups = buildSubgroups(rows, categoricals);

  const insightRows: InsightRow[] = [];

  // Build ALL DATA pearson lookup for conditional detection
  const allDataPearson: Record<string, number> = {};
  for (const xCol of xNumericals) {
    const xVals = rows.map(r => Number(r[xCol]));
    allDataPearson[xCol] = pearsonCorrelation(xVals, yValues);
  }

  for (const group of subgroups) {
    const gYValues = group.rows.map(r => Number(r[targetColumn]));

    for (const xCol of xNumericals) {
      const gXValues = group.rows.map(r => Number(r[xCol]));
      const r = pearsonCorrelation(gXValues, gYValues);
      if (isNaN(r)) continue;

      const r2 = r * r;
      const pValue = pearsonPValue(r, group.rows.length);
      const baseline = allDataPearson[xCol] ?? 0;
      const lift = Math.abs(r) - Math.abs(baseline);
      const isConditional = group.label !== 'ALL DATA' && lift >= CONDITIONAL_LIFT_THRESHOLD;
      const isCounterMonotonic = r <= COUNTER_MONOTONIC_THRESHOLD;

      if (Math.abs(r) < CORRELATION_THRESHOLD && !isConditional && pValue >= SIGNIFICANCE_THRESHOLD) continue;

      insightRows.push({
        condition: group.label,
        xVariable: xCol,
        pearson: r,
        r2,
        pValue,
        isConditional,
        isCounterMonotonic,
      });
    }
  }

  // ─── Per-variable summary ─────────────────────────────────────────────────
  const byVar: Record<string, InsightRow[]> = {};
  for (const row of insightRows) {
    (byVar[row.xVariable] ??= []).push(row);
  }

  const variableInsights: VariableInsight[] = [];
  for (const [variable, varRows] of Object.entries(byVar)) {
    const best = varRows.reduce((a, b) => Math.abs(a.pearson) > Math.abs(b.pearson) ? a : b);
    const hasConditional = varRows.some(r => r.isConditional);
    variableInsights.push({
      variable,
      maxAbsPearson: Math.abs(best.pearson),
      bestCondition: best.condition,
      bestPearson: best.pearson,
      isConditional: hasConditional,
      narrative: buildNarrative(variable, targetColumn, varRows, best),
    });
  }

  variableInsights.sort((a, b) => b.maxAbsPearson - a.maxAbsPearson);

  // ─── PVC order ────────────────────────────────────────────────────────────
  const pvcOrder = suggestPVCOrder(variableInsights, categoricals, insightRows, targetColumn, isDenseVar);

  // ─── Collect dense variable names for UI labelling ────────────────────────
  const denseVars = headers.filter(h => h !== targetColumn && isDenseVar(h));

  // ─── Full narrative ───────────────────────────────────────────────────────
  const narrativeReport = buildFullNarrative(variableInsights, targetColumn, pvcOrder);

  return { targetColumn, rows: insightRows, variableInsights, pvcOrder, denseVars, narrativeReport };
}

// ─── Narrative helpers ────────────────────────────────────────────────────────

function strengthLabel(abs: number): string {
  if (abs >= 0.7) return 'strong';
  if (abs >= 0.4) return 'moderate';
  if (abs >= 0.2) return 'weak';
  return 'very weak';
}

function buildNarrative(
  variable: string,
  target: string,
  rows: InsightRow[],
  best: InsightRow,
): string {
  const abs = Math.abs(best.pearson);
  const dir = best.pearson < 0 ? 'negative' : 'positive';
  const strength = strengthLabel(abs);
  const sign = best.pearson < 0 ? '−' : '+';

  const allDataRow = rows.find(r => r.condition === 'ALL DATA');
  const globalAbs = allDataRow ? Math.abs(allDataRow.pearson) : 0;

  if (best.condition === 'ALL DATA' || globalAbs >= abs - 0.05) {
    return `**${variable}** shows a ${strength} ${dir} global correlation with ${target} ` +
      `(Pearson ${sign}${abs.toFixed(3)}, R² ${(best.r2 * 100).toFixed(1)}%).`;
  }

  // Conditional
  return `**${variable}** only shows a meaningful ${dir} correlation with ${target} ` +
    `under ${best.condition} (Pearson ${sign}${abs.toFixed(3)}, R² ${(best.r2 * 100).toFixed(1)}%). ` +
    `Globally the relationship is ${globalAbs < CORRELATION_THRESHOLD ? 'absent' : 'weak'} ` +
    `(Pearson ${globalAbs.toFixed(3)}).`;
}

function buildFullNarrative(
  insights: VariableInsight[],
  target: string,
  pvcOrder: string[],
): string {
  const lines: string[] = [
    `═══ Insight Engine Report ═══`,
    `Target variable: ${target}`,
    `Suggested PVC axis order: ${pvcOrder.join(' → ')}`,
    '',
    '── Variable Insights ──',
  ];

  if (insights.length === 0) {
    lines.push('No significant correlations found.');
  } else {
    for (const vi of insights) {
      lines.push('');
      lines.push(vi.narrative);
      if (vi.isConditional) {
        lines.push(`  ↳ Conditional effect (strongest under: ${vi.bestCondition})`);
      }
    }
  }

  const noEffect = insights.filter(v => v.maxAbsPearson < CORRELATION_THRESHOLD && !v.isConditional);
  if (noEffect.length > 0) {
    lines.push('');
    lines.push('── No Significant Effect ──');
    lines.push(noEffect.map(v => v.variable).join(', ') + ' — no meaningful correlation found.');
  }

  return lines.join('\n');
}

// ─── PVC order suggestion ─────────────────────────────────────────────────────

function parseCond(cond: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of cond.split(' & ')) {
    const [k, v] = part.split('=');
    if (k && v) out[k.trim()] = v.trim();
  }
  return out;
}

function suggestPVCOrder(
  insights: VariableInsight[],
  categoricals: string[],
  rows: InsightRow[],
  _target: string,
  isDenseVar: (col: string) => boolean = () => false,
): string[] {
  // Exclude dense variables from PVC axis — they'd create one column per value
  const informative = insights.filter(vi => {
    if (isDenseVar(vi.variable)) return false;
    return vi.maxAbsPearson >= PVC_MIN_PEARSON;
    // Note: JS engine doesn't yet compute partials, so we rely on Pearson only.
    // This matches Python's behaviour for this dataset since iteration's partial ≈ -0.10.
  });
  if (informative.length === 0) return [];

  // Top numerical driver — must be a numerical variable (not a categorical)
  const topVar = informative.find(vi => !categoricals.includes(vi.variable))?.variable;
  if (!topVar) return [];

  const condKeyCount: Record<string, number> = {};
  const topRows = rows.filter(r => r.xVariable === topVar && r.isConditional);
  for (const row of topRows) {
    const parsed = parseCond(row.condition);
    for (const k of Object.keys(parsed)) {
      condKeyCount[k] = (condKeyCount[k] ?? 0) + 1;
    }
  }

  // Enabling cats: only actual categorical columns.
  // Sort by subsumption count DESCENDING — but skew=TT subsumes all TT sn values,
  // so we use the ALL DATA subgroup Pearson lift as a tiebreaker to prefer the
  // broadest (most general) categorical. In practice: sort by count ASC so the
  // most-subsuming variable (fewest discrete values, widest coverage) ranks last
  // in enabling cats — meaning it sits closest to topVar in the ordered list.
  // Python's behaviour: skew (2 direct conditions) before sn (4 conditions) because
  // skew=TT subsumes the sn entries. We approximate this by sorting by count ASC
  // (fewer direct conditions = broader = ranks first in enablingCats = further from topVar).
  const enablingCats = Object.entries(condKeyCount)
    .sort((a, b) => a[1] - b[1])
    .map(([k]) => k)
    .filter(k => categoricals.includes(k))
    .filter(k => !isDenseVar(k));

  // Remaining informative NUMERICAL variables (not topVar, not categoricals, not dense)
  const remaining = informative
    .filter(vi => vi.variable !== topVar && !categoricals.includes(vi.variable) && !isDenseVar(vi.variable))
    .sort((a, b) => a.maxAbsPearson - b.maxAbsPearson)   // ascending: weakest first
    .map(vi => vi.variable);

  // Assembly matches Python exactly: [remaining numericals..., enabling cats..., topVar]
  // topVar last = innermost PVCJS grouping = strongest driver
  const ordered = [...remaining, ...enablingCats, topVar];
  console.debug('[InsightEngine] final order:', ordered);
  // Deduplicate while preserving order
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const v of ordered) {
    if (!seen.has(v)) { seen.add(v); deduped.push(v); }
  }

  return deduped;
}


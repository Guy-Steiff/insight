#!/usr/bin/env node

import { readFile, realpath, writeFile } from 'node:fs/promises';
import { File } from 'node:buffer';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCanvas, SvgExportFlag } from '@napi-rs/canvas';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const requireFromRoot = createRequire(import.meta.url);

async function loadTypeScript(relativePath) {
  const filename = path.join(root, relativePath);
  const result = await build({
    entryPoints: [filename],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    write: false,
    plugins: [{
      name: 'external-exceljs',
      setup(plugin) {
        plugin.onResolve({ filter: /^exceljs$/ }, () => ({
          path: pathToFileURL(requireFromRoot.resolve('exceljs')).href,
          external: true,
        }));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}

const HELP = `Insight — hierarchical distribution chart CLI

USAGE
  node insight_cli.mjs -i <file.csv|file.xlsx> -p y=<column> -p x=<columns> [options] [output.svg|output.png]

OPTIONS
  -i <file>                 Input dataset
  -p <key=value>            Plot parameter; repeat as needed
  -y                        Allow overwriting the output
  -h, --help                Show this help

PARAMETERS
  y                         Y column (required)
  x                         X columns, outermost first (required): JSON array or comma-separated
  legend                    Column used to color points
  color                     blue-green-red | cool-warm | viridis | plasma
  jitter, boxplots          true/false (default true)
  quantize                  Numeric legend quantization, true/false (default true)
  reverse                   Reverse colors, true/false (default false)
  dense                     JSON array or comma-separated dense X columns; default: detected by cardinality
  fontSizes                 JSON array of X-axis label sizes (7–28), outermost first
  width, height             Output dimensions in pixels (default 968 x 580)
  title                     Optional chart title

Python-style aliases: str_yaxis_var_name, lst_xaxis_var_names, str_legend,
str_color_theme, int_jitter_points, int_boxplots, int_reverse_color_scheme,
int_continuous_scale, and str_title.

EXAMPLE
  node insight_cli.mjs -i data.csv \\
    -p 'y=NF (dB)' -p 'x=["Pin (dBm)","Freq","Offset (MHz)"]' \\
    -p 'legend=Temp' -p color=viridis chart.svg

The CLI plots the supplied data; it does not filter rows or run insight analysis.
Missing or non-numeric Y values are excluded, as in the main chart.
Output defaults to output.svg; a name without an extension gets .svg.
The output extension selects SVG or PNG. Legacy -o and -figure options remain supported.
`;

const aliases = {
  str_yaxis_var_name: 'y',
  lst_xaxis_var_names: 'x',
  str_legend: 'legend',
  str_color_theme: 'color',
  int_jitter_points: 'jitter',
  int_boxplots: 'boxplots',
  int_reverse_color_scheme: 'reverse',
  int_continuous_scale: 'quantize',
  str_title: 'title',
};
const parameterNames = new Set([
  'y', 'x', 'legend', 'color', 'jitter', 'boxplots', 'quantize', 'reverse',
  'dense', 'fontSizes', 'width', 'height', 'title',
]);

function parseArgs(args) {
  const result = { input: '', output: '', overwrite: false, help: false, params: {} };
  const next = (index, option) => {
    if (index + 1 >= args.length) throw new Error(`${option} requires a value`);
    return args[index + 1];
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help' || arg === '-help') result.help = true;
    else if (arg === '-y') result.overwrite = true;
    else if (arg === '-i') {
      if (result.input) throw new Error('Only one input file is supported');
      result.input = next(i++, arg);
    } else if (arg === '-o' || arg === '-figure') {
      if (result.output) throw new Error('Specify only one figure output');
      const value = next(i++, arg);
      if (!value) throw new Error(`${arg} requires a nonempty output filename`);
      if (arg === '-figure') {
        if (!value.startsWith('chart=') || value.length === 6) throw new Error('-figure expects chart=<output.svg|output.png>');
        result.output = value.slice(6);
      } else result.output = value;
    } else if (arg === '-p') {
      const value = next(i++, arg);
      const separator = value.indexOf('=');
      if (separator <= 0) throw new Error('-p expects key=value');
      const name = value.slice(0, separator).trim();
      const key = aliases[name] ?? name;
      if (!parameterNames.has(key)) throw new Error(`Unknown plot parameter: ${name}`);
      if (Object.hasOwn(result.params, key)) throw new Error(`Parameter specified more than once: ${key}`);
      result.params[key] = value.slice(separator + 1);
    } else if (!arg.startsWith('-')) {
      if (i !== args.length - 1) throw new Error('The output filename must be the last argument');
      if (result.output) throw new Error('Specify only one figure output');
      if (!arg) throw new Error('Output filename cannot be empty');
      result.output = arg;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return result;
}

function parseList(value, name) {
  if (value === undefined || value === '') return [];
  let list;
  if (value.trimStart().startsWith('[')) {
    try { list = JSON.parse(value); } catch { throw new Error(`${name} must be a JSON array or comma-separated list`); }
  } else list = value.split(',').map(item => item.trim());
  if (!Array.isArray(list) || list.some(item => typeof item !== 'string' || !item.trim())) {
    throw new Error(`${name} must contain nonempty column names`);
  }
  if (new Set(list).size !== list.length) throw new Error(`${name} contains duplicate columns`);
  return list;
}

function booleanParam(value, defaultValue, name) {
  if (value === undefined) return defaultValue;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new Error(`${name} must be true, false, 1, or 0`);
}

function dimension(value, fallback, name) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 300 || number > 10000) {
    throw new Error(`${name} must be an integer between 300 and 10000`);
  }
  return number;
}

function fontSizes(value, count) {
  if (value === undefined) return new Map();
  let sizes;
  try { sizes = JSON.parse(value); } catch { throw new Error('fontSizes must be a JSON array'); }
  if (!Array.isArray(sizes) || sizes.length !== count || sizes.some(n => !Number.isInteger(n) || n < 7 || n > 28)) {
    throw new Error('fontSizes must contain one integer between 7 and 28 per X variable');
  }
  return new Map(sizes.map((size, index) => [index, size]));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || process.argv.length === 2) {
    process.stdout.write(HELP);
    return;
  }
  const { params } = options;
  if (!options.input || !params.y) throw new Error('Input (-i), y, and x are required; use --help for usage');
  const xVariables = parseList(params.x, 'x');
  if (!xVariables.length) throw new Error('At least one X column is required');
  if (xVariables.includes(params.y)) throw new Error('Y cannot also be an X column');
  let output = options.output || 'output.svg';
  if (!path.extname(output)) output += '.svg';
  const ext = path.extname(output).toLowerCase();
  if (ext !== '.svg' && ext !== '.png') throw new Error('Output must have an .svg or .png extension');
  if (!/\.(csv|xlsx)$/i.test(options.input)) throw new Error('Input must be a CSV or XLSX file');

  const inputPath = await realpath(options.input);
  let outputPath;
  try { outputPath = await realpath(output); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    outputPath = path.resolve(output);
  }
  if (inputPath === outputPath) throw new Error('Output must not overwrite the input dataset');

  const parser = await loadTypeScript('app/lib/fileParser.ts');
  const bytes = await readFile(options.input);
  const parsed = await parser.parseFile(new File([bytes], path.basename(options.input)));
  const required = [params.y, ...xVariables, ...(params.legend ? [params.legend] : [])];
  const missing = required.filter(column => !parsed.headers.includes(column));
  if (missing.length) throw new Error(`Unknown column(s): ${missing.join(', ')}. Available: ${parsed.headers.join(', ')}`);
  if (parsed.warnings?.length) parsed.warnings.forEach(warning => console.error(`[insight] ${warning}`));

  const data = parsed.rows.filter(row => {
    const value = row[params.y];
    return value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
  });
  if (!data.length) throw new Error(`No rows have a numeric value for Y column "${params.y}"`);
  if (data.length !== parsed.rows.length) console.error(`[insight] Excluded ${parsed.rows.length - data.length} row(s) with invalid Y values`);

  const denseVars = params.dense === undefined
    ? xVariables.filter(column => new Set(parsed.rows.map(row => row[column])).size > Math.max(30, Math.floor(parsed.rows.length * 0.05)))
    : parseList(params.dense, 'dense');
  if (denseVars.some(column => !xVariables.includes(column))) throw new Error('dense may contain only selected X columns');
  const colorScheme = (params.color ?? 'blue-green-red').replaceAll('_', '-');
  const normalizedColor = colorScheme === 'blue-to-green-to-red' ? 'blue-green-red' : colorScheme;
  if (!['blue-green-red', 'cool-warm', 'viridis', 'plasma'].includes(normalizedColor)) {
    throw new Error(`Unsupported color scheme: ${params.color}`);
  }
  const width = dimension(params.width, 968, 'width');
  const height = dimension(params.height, 580, 'height');
  const sizes = fontSizes(params.fontSizes, xVariables.length);
  const chart = await loadTypeScript('app/lib/variabilityChart.ts');
  const columns = chart.buildChartColumns(data, xVariables, denseVars, 10);
  const canvas = ext === '.svg' ? createCanvas(width, height, SvgExportFlag.NoPrettyXML) : createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  chart.drawVariabilityChart(ctx, {
    width, height, data, yVariable: params.y, xVariables, columns,
    legendVariable: params.legend, colorScheme: normalizedColor,
    showJitter: booleanParam(params.jitter, true, 'jitter'),
    showBoxPlots: booleanParam(params.boxplots, true, 'boxplots'),
    quantizeLegend: booleanParam(params.quantize, true, 'quantize'),
    reverseColor: booleanParam(params.reverse, false, 'reverse'),
    fontSizeOverrides: sizes, jitter: new Map(), makeJitterKey: (_point, index) => index,
  });
  if (params.title) {
    ctx.fillStyle = '#e5e7eb';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(params.title, width / 2, 15);
  }
  let content;
  if (ext === '.svg') {
    content = canvas.getContent().toString().replace(/(<svg\b[^>]*>)/, '$1<rect width="100%" height="100%" fill="#111827"/>');
  } else {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    content = await canvas.encode('png');
  }
  await writeFile(output, content, { flag: options.overwrite ? 'w' : 'wx' });
  console.log(`[insight] Wrote ${output} (${data.length} plotted rows)`);
}

main().catch(error => {
  console.error(`[insight] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

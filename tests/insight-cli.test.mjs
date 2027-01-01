import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cli = path.join(root, 'insight_cli.mjs');

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'insight-cli-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'measurements.csv');
  await writeFile(input, '"group,outer",channel,temp,value\n4G_A,I,25,1\n4G_A,I,85,2\n4G_B,Q,25,3\n4G_B,Q,85,4\n4G_B,Q,25,\n');
  return { dir, input };
}

function run(args, cwd = root) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

test('renders vector SVG from a CSV with quoted headers and excludes invalid Y', async t => {
  const { dir, input } = await fixture(t);
  const output = path.join(dir, 'chart.svg');
  const result = run([
    '-i', input, '-figure', `chart=${output}`,
    '-p', 'y=value', '-p', 'x=["group,outer","channel"]',
    '-p', 'legend=temp', '-p', 'color=viridis', '-p', 'title=Group & value',
    '-p', 'fontSizes=[10,14]', '-p', 'dense=[]',
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Excluded 1 row/);
  assert.match(result.stdout, /4 plotted rows/);
  const svg = await readFile(output, 'utf8');
  assert.match(svg, /<svg\b/);
  assert.match(svg, /<path\b/);
  assert.match(svg, /Group &amp; value/);
  assert.match(svg, /4G_A/);
  assert.match(svg, /4G_B/);
  assert.doesNotMatch(svg, /<image\b/);
});

test('supports Python-style aliases, PNG output, and explicit overwrite', async t => {
  const { dir, input } = await fixture(t);
  const output = path.join(dir, 'chart.png');
  const args = [
    '-i', input, '-o', output,
    '-p', 'str_yaxis_var_name=value', '-p', 'lst_xaxis_var_names=channel',
    '-p', 'str_legend=temp', '-p', 'int_jitter_points=0',
    '-p', 'int_boxplots=0', '-p', 'str_color_theme=blue_to_green_to_red',
  ];
  assert.equal(run(args).status, 0);
  assert.deepEqual((await readFile(output)).subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const existing = await readFile(output);
  const rejected = run(args);
  assert.notEqual(rejected.status, 0);
  assert.deepEqual(await readFile(output), existing);
  assert.equal(run([...args, '-y']).status, 0);
});

test('rejects unknown parameters and columns without creating output', async t => {
  const { dir, input } = await fixture(t);
  const output = path.join(dir, 'chart.svg');
  const base = ['-i', input, '-o', output, '-p', 'y=value'];
  const unknown = run([...base, '-p', 'x=channel', '-p', 'notASetting=1']);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /Unknown plot parameter/);
  const missing = run([...base, '-p', 'x=missing']);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Unknown column/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('preserves numeric-prefixed labels when plotting XLSX', async t => {
  const { dir } = await fixture(t);
  const input = path.join(dir, 'measurements.xlsx');
  const output = path.join(dir, 'chart.svg');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('data');
  sheet.addRows([['band', 'value'], ['4G_A', 1], ['4G_B', 2]]);
  await workbook.xlsx.writeFile(input);
  const result = run(['-i', input, '-o', output, '-p', 'y=value', '-p', 'x=band']);
  assert.equal(result.status, 0, result.stderr);
  const svg = await readFile(output, 'utf8');
  assert.match(svg, /4G_A/);
  assert.match(svg, /4G_B/);
});

test('selects output format from the final positional filename and defaults to SVG', async t => {
  const { dir, input } = await fixture(t);
  const args = ['-i', input, '-p', 'y=value', '-p', 'x=channel'];

  const defaultResult = run(args, dir);
  assert.equal(defaultResult.status, 0, defaultResult.stderr);
  assert.match(await readFile(path.join(dir, 'output.svg'), 'utf8'), /<svg\b/);

  const noExtension = run([...args, 'my chart'], dir);
  assert.equal(noExtension.status, 0, noExtension.stderr);
  assert.match(await readFile(path.join(dir, 'my chart.svg'), 'utf8'), /<svg\b/);

  const png = run([...args, 'figure.PNG'], dir);
  assert.equal(png.status, 0, png.stderr);
  assert.deepEqual((await readFile(path.join(dir, 'figure.PNG'))).subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  const existing = await readFile(path.join(dir, 'my chart.svg'));
  assert.notEqual(run([...args, 'my chart'], dir).status, 0);
  assert.deepEqual(await readFile(path.join(dir, 'my chart.svg')), existing);
  assert.equal(run([...args, '-y', 'my chart'], dir).status, 0);
});

test('rejects unsupported extensions and positional output before options', async t => {
  const { dir, input } = await fixture(t);
  const args = ['-i', input, '-p', 'y=value', '-p', 'x=channel'];
  const unsupported = run([...args, 'chart.jpg'], dir);
  assert.notEqual(unsupported.status, 0);
  assert.match(unsupported.stderr, /Output must have an .svg or .png extension/);
  await assert.rejects(readFile(path.join(dir, 'chart.jpg')), { code: 'ENOENT' });
  const misplaced = run([...args, 'chart.svg', '-y'], dir);
  assert.notEqual(misplaced.status, 0);
  assert.match(misplaced.stderr, /output filename must be the last argument/i);
});


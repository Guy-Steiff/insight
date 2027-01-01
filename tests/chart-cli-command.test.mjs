import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, stop } from 'esbuild';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bundle = await build({
  stdin: {
    contents: `
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import Chart from './app/components/pvcjs/LiveVariabilityChart';
      export function render(sourceFileName) {
        return renderToStaticMarkup(React.createElement(Chart, {
          data: [{ group: 'A', value: 1 }, { group: 'B', value: 2 }],
          yVariable: 'value', xVariables: ['group'], statistics: {},
          showCliCommand: true, sourceFileName
        }));
      }
    `,
    resolveDir: root,
    loader: 'js',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(path.join(root, 'package.json'))});` },
  external: ['svgcanvas'],
  write: false,
});
stop();
const { render } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const decode = html => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

test('the chart CLI command uses the uploaded filename and quotes shell metacharacters', () => {
  const first = decode(render('rf_3_units_typical_reduced.csv'));
  assert.ok(first.includes("-i 'rf_3_units_typical_reduced.csv'"));
  assert.ok(first.includes('The CLI plots the original file and does not apply GUI value filters.'));
  assert.ok(!first.includes('-i insight-chart.csv'));
  assert.match(first, /insight-cli-chart\.svg<\/pre>/);

  const second = decode(render("owner's results.csv"));
  assert.ok(second.includes("-i 'owner'\\''s results.csv'"));
});

test('chart export controls expose labelled SVG icons for each format', () => {
  const html = decode(render('data.csv'));
  for (const format of ['SVG', 'PNG', 'CSV']) {
    assert.match(html, new RegExp(`aria-label="Download ${format}"[^>]*><svg[^>]*>[\\s\\S]*?<text[^>]*>${format}</text></svg></button>`));
  }
});

test('the chart requests an upload when no source filename is available', () => {
  const html = decode(render(undefined));
  assert.ok(html.includes('Upload a file to generate the command.'));
  assert.ok(!html.includes('node insight_cli.mjs -i'));
});

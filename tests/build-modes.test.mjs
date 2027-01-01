import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, stop } from 'esbuild';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

async function renderPage(mode) {
  const bundle = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { renderToStaticMarkup } from 'react-dom/server';
        import Page from './app/page';
        export default renderToStaticMarkup(React.createElement(Page));
      `,
      resolveDir: root,
      loader: 'js',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    define: { 'process.env.NODE_ENV': JSON.stringify(mode) },
    banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(path.join(root, 'package.json'))});` },
    plugins: [{
      name: 'capture-analysis-props',
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\/components\/InstantDiagnosticUpload$/ }, () => ({
          path: 'analysis',
          namespace: 'test',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: `
            import React from 'react';
            export default function Analysis({ showDonations }) {
              return React.createElement('div', { 'data-show-donations': String(showDonations) });
            }
          `,
          resolveDir: root,
          loader: 'js',
        }));
      },
    }],
    write: false,
  });
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`;
  return (await import(moduleUrl)).default;
}

test('development mode hides donations; production mode enables them on the same page', async () => {
  try {
    const development = await renderPage('development');
    const production = await renderPage('production');
    assert.match(development, /data-show-donations="false"/);
    assert.match(production, /data-show-donations="true"/);
    for (const html of [development, production]) {
      assert.match(html, /Reveal hidden structure in validation data/);
    }
  } finally {
    stop();
  }
});

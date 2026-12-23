// Bundles src/ into one self-contained index.html that opens without a server.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const { outputFiles } = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  charset: 'utf8',
  loader: { '.mp3': 'binary', '.wav': 'binary' },
  write: false,
});
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync('src/index.html', 'utf8'),
  tag = '<script src="game.js"></script>';
if (!html.includes(tag)) throw new Error('script tag not found in src/index.html');
const version = createHash('sha256')
    .update(js + html)
    .digest('hex')
    .slice(0, 6), // tells a cached copy from a new one
  number = JSON.parse(readFileSync('package.json', 'utf8')).version;
writeFileSync(
  'index.html',
  html.replace('version dev', `v${number} · ${version}`).replace(tag, () => `<script>${js}</script>`),
);
console.log('index.html', Math.round((js.length + html.length) / 1024) + ' kB');

// Bundles src/ into one self-contained index.html that opens without a server.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const { outputFiles } = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', charset: 'utf8', write: false });
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync('src/index.html', 'utf8'), tag = '<script src="game.js"></script>';
if (!html.includes(tag)) throw new Error('script tag not found in src/index.html');
writeFileSync('index.html', html.replace(tag, () => `<script>${js}</script>`));
console.log('index.html', Math.round((js.length + html.length) / 1024) + ' kB');

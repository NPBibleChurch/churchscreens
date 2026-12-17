// Copies the design system into src/ds so the app is self-contained and never calls Google Fonts
// (fonts are bundled through @fontsource instead: church networks are often locked down).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../../design-system');
const out = path.resolve(here, '../src/ds');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(src, 'tokens.css'), path.join(out, 'tokens.css'));
const css = fs.readFileSync(path.join(src, 'components/bundle.css'), 'utf8').replace(/@import url\([^)]*fonts\.googleapis[^)]*\);?/g, '/* fonts: bundled via @fontsource */');
fs.writeFileSync(path.join(out, 'bundle.css'), css);
fs.copyFileSync(path.join(src, 'components/bundle.js'), path.join(out, 'bundle.js'));
fs.copyFileSync(path.join(src, 'components/index.d.ts'), path.join(out, 'index.d.ts'));
fs.mkdirSync(path.resolve(here, '../public'), { recursive: true });
// The shipped logos carry provenance metadata; the favicon only needs the two paths.
fs.writeFileSync(path.resolve(here, '../public/favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#1D5C4D" d="M10 60V30a22 22 0 0 1 44 0v30z"/><path fill="#E9A23B" d="M22 50V32a10 10 0 0 1 20 0v18z"/></svg>');
console.log('design system synced');

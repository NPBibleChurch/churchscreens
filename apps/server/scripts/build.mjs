// Bundles the server (and the shared workspace package) into dist/index.mjs. Third-party packages stay external
// and are installed from dist/package.json, which this script also writes (the workspace dependency is dropped).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
mkdirSync(path.join(root, 'dist'), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/index.ts'), path.join(root, 'src/seed.ts')],
  outdir: path.join(root, 'dist'),
  outExtension: { '.js': '.mjs' },
  bundle: true, platform: 'node', target: 'node22', format: 'esm', sourcemap: true,
  packages: 'external',
  alias: { '@churchscreens/shared': path.resolve(root, '../../packages/shared/src/index.ts') },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});

const deps = { ...pkg.dependencies }; delete deps['@churchscreens/shared'];
// luxon and zod are used by the shared package, which is now bundled in.
writeFileSync(path.join(root, 'dist/package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, type: 'module', private: true, main: 'index.mjs', dependencies: deps, optionalDependencies: pkg.optionalDependencies ?? {} }, null, 2));

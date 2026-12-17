// Screenshot every key screen in light and dark (and mobile) against a running server.
// Usage: node tools/shots.mjs [baseUrl] [outDir] [only-substring]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(path.resolve('apps/server/package.json'));
const { chromium } = require('playwright');

const base = process.argv[2] ?? 'http://localhost:5173';
const out = path.resolve(process.argv[3] ?? 'docs/screenshots');
const only = process.argv[4];
fs.mkdirSync(out, { recursive: true });

const PAGES = [
  ['dashboard', '/'], ['slides', '/slides'], ['slides-pending', '/slides?status=pending'], ['slides-calendar', '/slides?view=calendar'],
  ['review', '@review'], ['slide-edit', '@edit'], ['media', '/media'], ['playlists', '/playlists'], ['schedule', '/schedule?week=1&screen=Lobby'],
  ['screens', '/screens'], ['settings', '/settings'], ['settings-members', '/settings/members'], ['settings-audit', '/settings/audit'],
];
const browser = await chromium.launch();
const run = async (theme, vp, suffix) => {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, colorScheme: theme, timezoneId: 'America/Indiana/Indianapolis' });
  await ctx.addInitScript((t) => localStorage.setItem('cs-theme', t), theme);
  const page = await ctx.newPage();
  const login = await page.request.post(`${base}/api/v1/auth/login`, { data: { email: 'noah@demo.churchscreens.test', password: 'demo-password-123' } });
  if (!login.ok()) throw new Error('login failed ' + login.status());
  const slides = await (await page.request.get(`${base}/api/v1/slides`)).json();
  const christmas = slides.items.find((s) => s.title.startsWith('Christmas Eve'));
  for (const [name, p] of PAGES) {
    if (only && !name.includes(only)) continue;
    const url = p === '@review' ? `/slides/${christmas.id}` : p === '@edit' ? `/slides/${christmas.id}?edit=1` : p;
    await page.goto(base + url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, `${name}-${theme}${suffix}.png`), fullPage: true });
    console.log('shot', name, theme, suffix || 'desktop');
  }
  await ctx.close();
};
await run('light', { width: 1440, height: 900 }, '');
await run('dark', { width: 1440, height: 900 }, '');
if (!only || only === 'mobile') { await run('light', { width: 390, height: 844 }, '-mobile'); }
await browser.close();

// Captures the screenshots used in the user docs from a freshly seeded server.
// Usage: node tools/docs-shots.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(path.resolve('apps/server/package.json'));
const { chromium } = require('playwright');
const sharp = require('sharp');

const base = process.argv[2] ?? 'http://localhost:8082';
const out = path.resolve(process.argv[3] ?? 'docs-site/assets/img');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'light', timezoneId: 'America/Indiana/Indianapolis' });
await ctx.addInitScript(() => localStorage.setItem('cs-theme', 'light'));
const page = await ctx.newPage();
const save = async (name, opts = {}) => {
  const raw = await page.screenshot({ fullPage: !!opts.full, ...(opts.clip ? { clip: opts.clip } : {}) });
  let img = sharp(raw); const m = await img.metadata();
  if (opts.maxH && m.height > opts.maxH) img = sharp(raw).extract({ left: 0, top: 0, width: m.width, height: opts.maxH });
  await img.png({ palette: true, quality: 92, compressionLevel: 9 }).toFile(path.join(out, `${name}.png`));
  console.log('shot', name);
};
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log('FAILED', name, String(e.message).split('\n')[0]); } };
const go = async (url, wait = 600) => { await page.goto(base + url, { waitUntil: 'networkidle' }); await page.waitForTimeout(wait); };

await step('login', async () => { await go('/login'); await save('login'); });
const login = await page.request.post(`${base}/api/v1/auth/login`, { data: { email: 'noah@demo.churchscreens.test', password: 'demo-password-123' } });
if (!login.ok()) throw new Error('login failed ' + login.status());
const api = async (u) => (await page.request.get(base + '/api/v1' + u)).json();
const slides = await api('/slides'); const byTitle = (t) => slides.items.find((s) => s.title.startsWith(t));
const pending = slides.items.find((s) => s.statuses?.includes('pending')) ?? byTitle('Christmas Eve');
const live = slides.items.find((s) => s.statuses?.includes('live'));
const screens = await api('/screens'); const lobby = screens.items?.find((s) => s.name === 'Lobby') ?? (screens.items ?? screens)[0];

await step('dashboard', async () => { await go('/'); await save('dashboard', { full: true, maxH: 1100 }); });
await step('slides', async () => { await go('/slides'); await save('slides', { full: true, maxH: 1100 }); });
await step('slides-calendar', async () => { await go('/slides?view=calendar'); await save('slides-calendar', { full: true, maxH: 1100 }); });
await step('slides-pending', async () => { await go('/slides?status=pending'); await save('slides-pending', { maxH: 800 }); });
await step('slide-review', async () => { await go(`/slides/${pending.id}`); await save('slide-review', { full: true, maxH: 1200 }); });
await step('slide-edit', async () => { await go(`/slides/${(live ?? pending).id}?edit=1`); await save('slide-edit', { full: true, maxH: 1500 }); });
await step('slide-designer', async () => {
  await go('/slides/design'); await page.getByLabel('Small heading (optional)').fill('This Sunday');
  await page.getByLabel('Headline').fill('Easter Service at 10 AM'); await page.getByLabel('Details (optional)').fill('Invite a friend. Coffee and donuts in the lobby afterwards.');
  await page.getByRole('button', { name: '#1f6f5a' }).first().click(); await page.getByLabel(/Blend to a second colour/).check();
  await page.waitForTimeout(500); await save('slide-designer', { full: true, maxH: 1200 });
});
await step('media', async () => { await go('/media'); await save('media', { full: true, maxH: 1100 }); });
await step('media-asset', async () => { await go('/media'); await page.locator('button:has(img)').first().click(); await page.waitForTimeout(800); await save('media-asset'); await page.keyboard.press('Escape'); });
await step('media-add-web', async () => { await go('/media'); await page.getByRole('button', { name: 'Add web page or stream' }).click(); await page.waitForTimeout(500); await save('media-add-web'); await page.keyboard.press('Escape'); });
await step('playlists', async () => { await go('/playlists'); await save('playlists', { full: true, maxH: 1300 }); });
await step('schedule', async () => { await go('/schedule'); await save('schedule', { full: true, maxH: 1400 }); });
await step('screens', async () => { await go('/screens'); await save('screens', { full: true, maxH: 1100 }); });
await step('screen-detail', async () => { await go('/screens'); await page.getByText('Lobby', { exact: false }).first().click(); await page.waitForTimeout(700); await save('screen-detail'); await page.keyboard.press('Escape'); });
await step('screen-pair', async () => { await go('/screens'); await page.getByRole('button', { name: 'Pair a screen' }).click(); await page.waitForTimeout(500); await save('screen-pair'); await page.keyboard.press('Escape'); });
await step('screen-groups', async () => { await go('/screens'); await page.getByRole('button', { name: 'Groups' }).click(); await page.waitForTimeout(500); await save('screen-groups'); await page.keyboard.press('Escape'); });
await step('screen-preview', async () => { await go(`/screens/${lobby.id}/preview`, 1500); await save('screen-preview', { full: true, maxH: 1100 }); });
await step('settings-general', async () => { await go('/settings'); await save('settings-general', { full: true, maxH: 1300 }); });
await step('settings-locations', async () => { await go('/settings/locations'); await save('settings-locations', { full: true, maxH: 900 }); });
await step('settings-members', async () => { await go('/settings/members'); await save('settings-members', { full: true, maxH: 1000 }); });
await step('settings-invite', async () => { await go('/settings/members'); await page.getByRole('button', { name: 'Invite someone' }).click(); await page.waitForTimeout(500); await save('settings-invite'); await page.keyboard.press('Escape'); });
await step('settings-tokens', async () => { await go('/settings/tokens'); await save('settings-tokens', { full: true, maxH: 900 }); });
await step('settings-storage', async () => { await go('/settings/storage'); await save('settings-storage', { full: true, maxH: 900 }); });
await step('settings-audit', async () => { await go('/settings/audit'); await save('settings-audit', { full: true, maxH: 1000 }); });
await step('account', async () => { await go('/account'); await save('account', { full: true, maxH: 1300 }); });
await browser.close();

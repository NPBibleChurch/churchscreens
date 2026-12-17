import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url + '/../../apps/server/package.json')('playwright');
const base = 'http://localhost:5173'; const out = 'docs/screenshots/mobile-audit';
const b = await chromium.launch();
async function sess(email, scheme = 'light') {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
  const p = await ctx.newPage(); await p.goto(base + '/login');
  await p.getByLabel(/email/i).fill(email); await p.getByLabel(/password/i).fill('demo-password-123');
  await p.getByRole('button', { name: /sign in/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith('/login')); return p;
}
const vwCheck = async (p, n) => { const r = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); console.log(r[0] > r[1] ? 'OVERFLOW' : 'ok      ', n, r.join('/')); };
const snap = async (p, n, full = false) => { await p.waitForTimeout(700); await vwCheck(p, n); await p.screenshot({ path: `${out}/${n}.png`, fullPage: full }); };
const tryClick = async (p, loc, n) => { try { await loc.first().click({ timeout: 4000 }); return true; } catch { console.log('could not open', n); return false; } };
let p = await sess('noah@demo.churchscreens.test');
await p.goto(base + '/settings/members'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('button', { name: /invite someone/i }), 'invite')) await snap(p, 'dlg-invite');
await p.goto(base + '/schedule'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('button', { name: /add one-time/i }), 'one-time')) await snap(p, 'dlg-onetime', true);
await p.goto(base + '/schedule'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('button', { name: /add block/i }), 'block')) await snap(p, 'dlg-block', true);
await p.goto(base + '/screens'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('button', { name: /pair a screen/i }), 'pair')) await snap(p, 'dlg-pair', true);
await p.goto(base + '/screens'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('heading', { name: 'Lobby' }), 'screen')) await snap(p, 'screen-detail', true);
await p.goto(base + '/media'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('button', { name: /add web page/i }), 'addurl')) await snap(p, 'dlg-addurl');
await p.goto(base + '/media'); await p.waitForTimeout(800); if (await tryClick(p, p.locator('img').first(), 'asset')) await snap(p, 'media-detail', true);
await p.goto(base + '/slides/new'); await p.waitForTimeout(800); if (await tryClick(p, p.getByRole('button', { name: /choose graphic/i }), 'picker')) await snap(p, 'dlg-picker');
await p.goto(base + '/playlists'); await p.waitForTimeout(800); await p.goto(base + '/settings/tokens'); await p.waitForTimeout(500);
await p.goto(base + '/slides?status=pending'); await p.waitForTimeout(800); await p.locator('a[href^="/slides/"]').nth(1).click(); await snap(p, 'review-new-slide', true);
// editor
p = await sess('sarah@demo.churchscreens.test');
await p.goto(base + '/'); await snap(p, 'editor-dashboard', true);
await p.goto(base + '/slides'); await snap(p, 'editor-slides', true);
await p.locator('a[href^="/slides/"]').first().click(); await snap(p, 'editor-slide-edit', true);
// dark
p = await sess('noah@demo.churchscreens.test', 'dark');
for (const [n, u] of [['dark-dashboard', '/'], ['dark-slides', '/slides'], ['dark-schedule', '/schedule'], ['dark-settings', '/settings/members']]) { await p.goto(base + u); await snap(p, n, true); }
// public pages
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
const q = await ctx.newPage(); await q.goto(base + '/magic'); await snap(q, 'public-magic'); await q.goto(base + '/invite/bogus'); await snap(q, 'public-invite');
await b.close();

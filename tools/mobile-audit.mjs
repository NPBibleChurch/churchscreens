import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url + '/../../apps/server/package.json')('playwright');
const base = process.argv[2] ?? 'http://localhost:5173';
const out = 'docs/screenshots/mobile-audit';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
const overflow = async (name) => {
  const r = await p.evaluate(() => {
    const vw = document.documentElement.clientWidth; const bad = [];
    document.querySelectorAll('body *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && r.right > vw + 1 && !e.closest('[data-allow-scroll],.overflow-x-auto,.cs-scroll') ) { let a = e, clipped = false; while (a && a !== document.body) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { clipped = true; break; } a = a.parentElement; } if (!clipped && bad.length < 4) bad.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)} right=${Math.round(r.right)}`); } });
    return { sw: document.documentElement.scrollWidth, vw, bad };
  });
  console.log(r.sw > r.vw + 1 || r.bad.length ? 'OVERFLOW' : 'ok      ', name, r.sw, '/', r.vw, r.bad.join(' | '));
};
const shot = async (name) => { await p.waitForTimeout(900); await overflow(name); await p.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
// public pages
await p.goto(base + '/login'); await shot('login');
await p.getByLabel(/email/i).fill('noah@demo.churchscreens.test'); await p.getByLabel(/password/i).fill('demo-password-123');
await p.getByRole('button', { name: /sign in/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
const routes = [['dashboard', '/'], ['slides', '/slides'], ['slides-pending', '/slides?status=pending'], ['slide-new', '/slides/new'], ['media', '/media'], ['playlists', '/playlists'], ['schedule', '/schedule'], ['schedule-week', '/schedule?week=1&screen=Lobby'], ['screens', '/screens'], ['account', '/account'], ['settings-general', '/settings'], ['settings-locations', '/settings/locations'], ['settings-members', '/settings/members'], ['settings-tokens', '/settings/tokens'], ['settings-storage', '/settings/storage'], ['settings-audit', '/settings/audit']];
for (const [n, u] of routes) { await p.goto(base + u); await shot(n); }
// drill-downs
await p.goto(base + '/slides?status=pending'); await p.waitForTimeout(800);
const cards = p.locator('a[href^="/slides/"]'); console.log('slide links', await cards.count());
await cards.first().click(); await shot('slide-review-or-edit');
await p.goto(base + '/slides?status=live'); await p.waitForTimeout(800); await p.locator('a[href^="/slides/"]').first().click(); await shot('slide-edit-live');
await p.goto(base + '/playlists'); await p.waitForTimeout(800);
// menu drawer
await p.goto(base + '/'); await p.waitForTimeout(800);
const menu = p.getByRole('button', { name: /menu|open navigation/i }).first();
if (await menu.count()) { await menu.click(); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/drawer.png` }); } else console.log('NO MENU BUTTON');
await b.close();

// iOS Safari zooms the page when a focused text control has a font size under 16px. Lists any such controls on key pages (phone emulation).
import { chromium, devices } from 'playwright';
const base = process.env.BASE ?? 'http://localhost:8080';
const b = await chromium.launch(); const c = await b.newContext({ ...devices['iPhone 14'] }); const p = await c.newPage();
await p.goto(base + '/login');
const small = async (label) => {
  const r = await p.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]), select, textarea')]
    .filter((e) => e.offsetParent !== null).map((e) => ({ el: e.tagName.toLowerCase() + (e.type ? `[${e.type}]` : ''), label: e.getAttribute('aria-label') || e.name || e.placeholder || '', px: parseFloat(getComputedStyle(e).fontSize) })).filter((x) => x.px < 16));
  console.log(label, r.length ? JSON.stringify(r) : 'ok');
};
await small('login');
await p.getByLabel(/email/i).fill('noah@demo.churchscreens.test'); await p.getByLabel(/password/i).fill('demo-password-123');
await p.getByRole('button', { name: /sign in/i }).first().click(); await p.waitForURL((u) => !u.pathname.includes('login'));
for (const path of ['/slides', '/media', '/screens', '/settings/members', '/settings/general', '/account', '/slides/new']) { await p.goto(base + path); await p.waitForTimeout(700); await small(path); }
await p.goto(base + '/settings/members'); await p.getByRole('button', { name: 'Invite someone' }).click(); await p.waitForTimeout(300); await small('invite dialog');
await b.close();

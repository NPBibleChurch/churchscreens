import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url + '/../../apps/server/package.json')('playwright');
const base = process.argv[2] ?? 'http://localhost:8080';
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const check = async (name) => {
  const bad = await p.evaluate(() => {
    const sel = 'button, [role=button], [role=tab], [role=switch], a[href], select, summary, input[type=checkbox], input[type=radio], input[type=file], label[for], [onclick]';
    const out = [];
    document.querySelectorAll(sel).forEach((e) => {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
      const dis = e.disabled || e.getAttribute('aria-disabled') === 'true';
      const want = dis ? 'not-allowed' : 'pointer'; const got = getComputedStyle(e).cursor;
      if (got !== want) out.push(`${e.tagName.toLowerCase()}[${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24)}] ${got}≠${want}`);
    });
    return out;
  });
  console.log(bad.length ? 'BAD ' : 'ok  ', name, bad.slice(0, 6).join(' | ')); return bad.length;
};
let total = 0;
await p.goto(base + '/login'); total += await check('login');
await p.getByLabel(/email/i).fill('noah@demo.churchscreens.test'); await p.getByLabel(/password/i).fill('demo-password-123');
await p.getByRole('button', { name: /sign in/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
for (const u of ['/', '/slides', '/slides?status=pending', '/slides/new', '/media', '/playlists', '/schedule', '/screens', '/account', '/settings', '/settings/locations', '/settings/members', '/settings/tokens', '/settings/storage', '/settings/audit']) { await p.goto(base + u); await p.waitForTimeout(900); total += await check(u); }
// slide detail + dialogs
await p.goto(base + '/slides?status=pending'); await p.waitForTimeout(800); await p.locator('a[href^="/slides/"]').first().click(); await p.waitForTimeout(800); total += await check('review');
await p.goto(base + '/slides?status=live'); await p.waitForTimeout(800); await p.locator('a[href^="/slides/"]').first().click(); await p.waitForTimeout(800); total += await check('slide-edit');
for (const [u, btn] of [['/settings/members', /invite someone/i], ['/schedule', /add one-time/i], ['/schedule', /add block/i], ['/screens', /pair a screen/i], ['/media', /add web page/i], ['/slides/new', /choose graphic/i]]) {
  await p.goto(base + u); await p.waitForTimeout(700); await p.getByRole('button', { name: btn }).first().click(); await p.waitForTimeout(500); total += await check('dialog ' + btn);
}
await p.goto(base + '/slides'); await p.waitForTimeout(700); await p.getByRole('button', { name: /^calendar$/i }).click().catch(() => {}); await p.waitForTimeout(500); total += await check('slides calendar');
await b.close(); console.log('total bad:', total);

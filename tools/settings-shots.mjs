import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url + '/../../apps/server/package.json')('playwright');
const base = process.argv[2] ?? 'http://localhost:5173';
const b = await chromium.launch();
for (const theme of ['light', 'dark']) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
  const p = await ctx.newPage();
  await p.addInitScript((t) => localStorage.setItem('cs-theme', t), theme);
  await p.goto(base + '/login');
  await p.getByLabel(/email/i).fill('noah@demo.churchscreens.test'); await p.getByLabel(/password/i).fill('demo-password-123');
  await p.getByRole('button', { name: /sign in/i }).click(); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
  await p.goto(base + '/settings'); await p.waitForTimeout(1200);
  await p.goto(base + '/account'); await p.waitForTimeout(1200);
  await p.screenshot({ path: `docs/screenshots/account-${theme}.png`, fullPage: true }); console.log(theme, 'account page');
  await p.goto(base + '/settings'); await p.waitForTimeout(1200);
  const tabs = await p.getByRole('tab').allInnerTexts();
  for (const t of tabs) {
    await p.getByRole('tab', { name: t, exact: true }).click(); await p.waitForTimeout(900);
    await p.screenshot({ path: `docs/screenshots/settings/${t.toLowerCase().replace(/\W+/g, '-')}-${theme}.png`, fullPage: true });
    console.log(theme, t);
  }
}
await b.close();

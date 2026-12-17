// Multi-tenant smoke test against a SELF_HOSTED=false server (default http://localhost:8081).
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd()+'/apps/server/package.json')('playwright');
const BASE = process.env.BASE ?? 'http://localhost:8081'; const OUT = '/tmp/ui/mt'; const stamp = Date.now().toString().slice(-6);
const b = await chromium.launch(); const log = (...a) => console.log(...a);
async function signup(orgName, email) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p = await ctx.newPage();
  await p.goto(BASE + '/login'); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/login.png` });
  await p.goto(BASE + '/setup'); await p.waitForTimeout(500);
  await p.getByLabel('Church name').fill(orgName); await p.getByLabel('Your name').fill('Tester'); await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill('demo-password-123');
  await p.getByRole('button', { name: /create account/i }).click(); await p.waitForTimeout(1500);
  return { ctx, p };
}
const A = await signup('Grace Church ' + stamp, `a${stamp}@mt.churchscreens.test`);
log('A after signup:', A.p.url()); await A.p.screenshot({ path: `${OUT}/a-dashboard.png` });
const B = await signup('Hope Chapel ' + stamp, `b${stamp}@mt.churchscreens.test`);
log('B after signup:', B.p.url());
const meA = await A.p.evaluate(() => fetch('/api/v1/auth/me', { credentials: 'include' }).then((r) => r.json())); log('A orgs:', meA.orgs.map((o) => o.slug + ':' + o.role));
const meB = await B.p.evaluate(() => fetch('/api/v1/auth/me', { credentials: 'include' }).then((r) => r.json())); log('B orgs:', meB.orgs.map((o) => o.slug + ':' + o.role));
// Isolation: A must not read B's org.
const cross = await A.p.evaluate((slug) => fetch(`/api/v1/orgs/${slug}/slides`, { credentials: 'include' }).then((r) => r.status), meB.orgs[0].slug); log('A reading B slides ->', cross);
const crossB = await A.p.evaluate((slug) => fetch(`/api/v1/orgs/${slug}/members`, { credentials: 'include' }).then((r) => r.status), meB.orgs[0].slug); log('A reading B members ->', crossB);

// --- UI flows -------------------------------------------------------------
const slugA = meA.orgs[0].slug;
log('A url prefix:', new URL(A.p.url()).pathname);
await A.p.screenshot({ path: `${OUT}/a-dashboard.png` });
// Deep link without a prefix gets one.
await A.p.goto(BASE + '/slides'); await A.p.waitForTimeout(900); log('deep link /slides ->', new URL(A.p.url()).pathname);
// Create a second church from the switcher.
await A.p.getByLabel('Church', { exact: true }).selectOption('__new'); await A.p.waitForTimeout(400);
await A.p.getByLabel('Church name').fill('Second Campus ' + stamp); await A.p.screenshot({ path: `${OUT}/new-church-dialog.png` });
await A.p.getByRole('button', { name: 'Create church' }).click(); await A.p.waitForTimeout(1500);
log('after create ->', new URL(A.p.url()).pathname);
await A.p.screenshot({ path: `${OUT}/second-church.png` });
// Same user, other church: data is separate and switching works.
await A.p.getByLabel('Church', { exact: true }).selectOption(slugA); await A.p.waitForTimeout(1500);
log('switched back ->', new URL(A.p.url()).pathname);
// Account page: churches list and leave.
await A.p.goto(BASE + '/account'); await A.p.waitForTimeout(900); await A.p.screenshot({ path: `${OUT}/account-churches.png`, fullPage: true });
await A.p.getByRole('listitem').filter({ hasText: 'Second Campus' }).getByRole('button', { name: 'Leave' }).click(); await A.p.waitForTimeout(400);
await A.p.getByRole('button', { name: 'Leave', exact: true }).last().click(); await A.p.waitForTimeout(1800);
const meA2 = await A.p.evaluate(() => fetch('/api/v1/auth/me', { credentials: 'include' }).then((r) => r.json())); log('A orgs after leaving (sole owner should be refused):', meA2.orgs.length);
// Instance admin.
let R = await signup('Root Church ' + stamp, 'root@mt.churchscreens.test');
if (new URL(R.p.url()).pathname.startsWith('/setup')) { // the instance admin already exists from an earlier run: sign in instead
  await R.p.goto(BASE + '/login'); await R.p.getByLabel(/email/i).fill('root@mt.churchscreens.test'); await R.p.getByLabel(/password/i).fill('demo-password-123'); await R.p.getByRole('button', { name: /sign in/i }).click(); await R.p.waitForTimeout(1500);
}
if (R) { await R.p.goto(BASE + '/admin'); await R.p.waitForTimeout(1200); await R.p.screenshot({ path: `${OUT}/instance-admin.png` }); log('instance console rows:', await R.p.locator('tbody tr').count()); }

// Limits and suspension, set by the instance admin through the UI/API.
if (R) {
  await R.p.goto(BASE + '/admin'); await R.p.waitForTimeout(1000);
  const row = R.p.locator('tbody tr').filter({ hasText: slugA }); await row.getByRole('button', { name: 'Limits' }).click();
  await R.p.getByLabel('Screen limit').fill('0'); await R.p.getByLabel('Storage limit (GB)').fill('0.001'); await R.p.screenshot({ path: `${OUT}/limits-dialog.png` });
  await R.p.getByRole('button', { name: 'Save limits' }).click(); await R.p.waitForTimeout(900);
  log('limits shown:', (await row.textContent()).replace(/\s+/g, ' ').slice(0, 140));
  const pair = await A.p.evaluate(async (slug) => { const r = await fetch(`/api/v1/orgs/${slug}/screens`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Lobby', groupIds: [], resolution: { width: 1920, height: 1080 }, frameRate: 30, audioEnabled: false }) }); return [r.status, (await r.json()).error?.message]; }, slugA);
  log('create screen over limit ->', pair);
  await row.getByRole('button', { name: 'Suspend' }).click(); await R.p.waitForTimeout(900);
  await A.p.goto(BASE + `/o/${slugA}/slides`); await A.p.waitForTimeout(1200); await A.p.screenshot({ path: `${OUT}/suspended.png` });
  log('suspended page text:', (await A.p.locator('main, body').first().innerText()).replace(/\s+/g, ' ').slice(0, 160));
  await row.getByRole('button', { name: 'Reactivate' }).click(); await R.p.waitForTimeout(600);
}
await b.close();

// Drives the admin UI like a person: editor creates/submits, admin approves; editor edits a live slide, admin rejects.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url + '/../../apps/server/package.json')('playwright');
import { createRequire as cr } from 'node:module';
const base = process.argv[2] ?? 'http://localhost:5173';
const out = 'docs/screenshots/flows';
const browser = await chromium.launch();
const log = (...a) => console.log(...a);
async function session(email) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(base + '/login');
  await p.getByLabel(/email/i).fill(email); await p.getByLabel(/password/i).fill('demo-password-123');
  await p.getByRole('button', { name: /sign in/i }).click();
  await p.waitForURL((u) => !u.pathname.startsWith('/login'));
  return p;
}
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png`, fullPage: true });
const title = 'Flow test slide ' + Date.now().toString().slice(-4);

const ed = await session('sarah@demo.churchscreens.test');
await ed.goto(base + '/slides/new'); await ed.waitForTimeout(1500);
await shot(ed, '01-editor-new');
await ed.getByRole('button', { name: /choose|change graphic|pick/i }).first().click();
await ed.waitForTimeout(500); await shot(ed, '02-editor-picker');
await ed.getByRole('dialog').getByText('youth-lock-in.png').first().click();
await ed.waitForTimeout(300);
if (await ed.getByRole('dialog').count()) await ed.getByRole('dialog').getByRole('button', { name: /use|select|choose|done/i }).first().click().catch(() => {});
await ed.getByLabel('Title', { exact: true }).fill(title);
await ed.getByRole('button', { name: /^Next 7 days$/ }).click();
await shot(ed, '03-editor-filled');
await ed.getByRole('button', { name: /submit for approval/i }).click();
await ed.waitForTimeout(1000); await shot(ed, '04-editor-submitted');
log('editor submitted:', title, ed.url());

const ad = await session('noah@demo.churchscreens.test');
await ad.goto(base + '/slides?tab=pending'); await ad.waitForTimeout(1500); await shot(ad, '05-admin-pending-list');
await ad.getByText(title).first().click(); await ad.waitForTimeout(1500); await shot(ad, '06-admin-review');
await ad.getByRole('button', { name: /approve/i }).click(); await ad.waitForTimeout(1000); await shot(ad, '07-admin-approved');
await ad.goto(base + '/slides'); await ad.waitForTimeout(1500); await shot(ad, '08-admin-live-list');
log('approved; live list contains title:', await ad.getByText(title).count() > 0);

// Editor edits the now-live slide -> pending revision
await ed.goto(base + '/slides'); await ed.getByText(title).first().click(); await ed.waitForTimeout(1500);
await ed.getByLabel('Title', { exact: true }).fill(title + ' (edited)');
await ed.getByRole('button', { name: /submit .*approval|submit change|submit/i }).first().click(); await ed.waitForTimeout(1000); await shot(ed, '09-editor-edit-submitted');
await ad.goto(base + '/slides?tab=pending'); await ad.getByText(title).first().click(); await ad.waitForTimeout(1500); await shot(ad, '10-admin-review-edit');
const note = ad.getByRole('textbox').last(); if (await note.count()) await note.fill('Please keep the original wording.');
await shot(ad, '11-admin-reject-note');
await ad.getByRole('button', { name: /^reject/i }).click(); await ad.waitForTimeout(1000); await shot(ad, '12-admin-rejected');
await ed.goto(base + '/slides'); await ed.getByText(title).first().click(); await ed.waitForTimeout(1500); await shot(ed, '13-editor-sees-rejection');
log('title after reject (editor sees):', await ed.getByLabel('Title', { exact: true }).inputValue());
await browser.close();

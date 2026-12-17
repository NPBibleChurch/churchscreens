import { chromium } from 'playwright'; import fs from 'node:fs';
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 700, height: 800 }, deviceScaleFactor: 2 })).newPage();
for (const f of fs.readdirSync('/tmp/ui/emails').filter((f) => f.endsWith('.html'))) { await p.goto('file:///tmp/ui/emails/' + f); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/ui/emails/' + f.replace('.html', '.png'), fullPage: true }); }
await b.close();

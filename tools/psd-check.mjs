// Uploads a real PSD through the Media page and shows the result.
import { chromium } from 'playwright';
const base = process.env.BASE ?? 'http://localhost:8080'; const file = process.argv[2];
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto(base + '/login');
await p.getByLabel(/email/i).fill('noah@demo.churchscreens.test'); await p.getByLabel(/password/i).fill('demo-password-123');
await p.getByRole('button', { name: /sign in/i }).first().click(); await p.waitForURL((u) => !u.pathname.includes('login'));
await p.goto(base + '/media'); await p.waitForTimeout(800);
await p.locator('input[type=file]').setInputFiles(file);
await p.waitForTimeout(6000);
await p.screenshot({ path: '/tmp/ui/psd-media.png' });
await b.close();

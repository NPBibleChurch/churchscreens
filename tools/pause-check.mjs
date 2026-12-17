// Pauses a live slide in the browser, checks the playlist stops counting it, then resumes it.
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd()+'/apps/server/package.json')('playwright');
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:1000},deviceScaleFactor:1.5}); const p=await ctx.newPage();
await p.goto('http://localhost:8080/login'); await p.getByLabel(/email/i).fill('noah@demo.churchscreens.test'); await p.getByLabel(/password/i).fill('demo-password-123'); await p.getByRole('button',{name:/sign in/i}).click(); await p.waitForURL(u=>!u.pathname.startsWith('/login'));
const api=(path,opt)=>p.evaluate(async([path,opt])=>{const r=await fetch(path,{credentials:'include',headers:{'content-type':'application/json'},...opt});return r.json();},[path,opt]);
await p.goto('http://localhost:8080/slides?status=live'); await p.waitForTimeout(1000);
const row=p.locator('a[href^="/slides/"]').filter({hasText:'Live'}).filter({hasNotText:'Edit pending'}).first(); const title=(await row.textContent()).trim().slice(0,40); await row.click(); await p.waitForTimeout(1000);
console.log('slide:', title);
await p.getByRole('button',{name:'Pause',exact:true}).click(); await p.waitForTimeout(1200);
console.log('banner:', await p.getByText('This slide is paused').count(), 'resume btn:', await p.getByRole('button',{name:'Resume playing'}).count());
await p.screenshot({path:'/tmp/ui/paused.png'});
const slug=p.url();
await p.goto('http://localhost:8080/slides'); await p.waitForTimeout(1000); await p.screenshot({path:'/tmp/ui/paused-list.png'});
await p.goto(slug); await p.waitForTimeout(800);
await p.getByRole('button',{name:'Resume playing'}).click(); await p.waitForTimeout(1200);
console.log('resumed, pause btn back:', await p.getByRole('button',{name:'Pause',exact:true}).count());
await b.close();

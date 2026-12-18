/**
 * Demo data through the real API (so it doubles as an end-to-end check).
 *   npm run seed -w @churchscreens/server           (server on http://localhost:8080, empty database)
 */
import sharp from 'sharp';
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';

const BASE = process.env.SEED_URL ?? 'http://localhost:8080';
const MONGO = process.env.MONGO_URL ?? 'mongodb://127.0.0.1:27017/churchscreens';
const PASSWORD = 'demo-password-123';

class Client {
  cookie = '';
  constructor(public name: string) {}
  async call(method: string, url: string, body?: any, raw?: FormData) {
    const res = await fetch(BASE + url, { method, headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const sc = res.headers.getSetCookie?.() ?? [];
    for (const c of sc) if (c.startsWith('cs_session=')) this.cookie = c.split(';')[0];
    const text = await res.text(); let json: any; try { json = JSON.parse(text); } catch { json = text; }
    if (!res.ok) throw new Error(`${this.name} ${method} ${url} → ${res.status} ${text.slice(0, 300)}`);
    return json;
  }
  get = (u: string) => this.call('GET', u);
  post = (u: string, b?: any) => this.call('POST', u, b ?? {});
  patch = (u: string, b: any) => this.call('PATCH', u, b);
  put = (u: string, b: any) => this.call('PUT', u, b);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function art(o: { bg: string; kicker: string; title: string; sub?: string; accent?: string }) {
  const lines = o.title.length > 22 ? [o.title.slice(0, o.title.lastIndexOf(' ', 22)), o.title.slice(o.title.lastIndexOf(' ', 22) + 1)] : [o.title];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <rect width="1920" height="1080" fill="${o.bg}"/>
  <path d="M1250 1080V560a330 330 0 0 1 660 0v520z" fill="${o.accent ?? '#E9A23B'}" opacity="0.14"/>
  <path d="M1360 1080V590a220 220 0 0 1 440 0v490z" fill="${o.accent ?? '#E9A23B'}" opacity="0.22"/>
  <circle cx="1580" cy="640" r="70" fill="${o.accent ?? '#E9A23B'}" opacity="0.9"/>
  <text x="120" y="${lines.length > 1 ? 620 : 700}" font-family="Helvetica, Arial, sans-serif" font-size="34" font-weight="700" letter-spacing="6" fill="#ffffff" opacity="0.8">${esc(o.kicker.toUpperCase())}</text>
  ${lines.map((l, i) => `<text x="116" y="${(lines.length > 1 ? 740 : 820) + i * 120}" font-family="Helvetica, Arial, sans-serif" font-size="108" font-weight="700" fill="#ffffff">${esc(l)}</text>`).join('')}
  ${o.sub ? `<text x="120" y="${(lines.length > 1 ? 740 : 820) + lines.length * 120 + 10}" font-family="Helvetica, Arial, sans-serif" font-size="48" fill="#ffffff" opacity="0.9">${esc(o.sub)}</text>` : ''}
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function main() {
  const admin = new Client('noah');
  const status = await admin.get('/api/v1/setup/status');
  if (!status.needsSetup) throw new Error('This server is already set up. Seed an empty database.');
  await admin.post('/api/v1/setup', { orgName: 'Grace Community Church', name: 'Noah', email: 'noah@demo.churchscreens.test', password: PASSWORD, timezone: 'America/Indiana/Indianapolis' });
  console.log('✓ org + owner');

  const editors: Client[] = [];
  for (const [name, email] of [['Sarah Mitchell', 'sarah@demo.churchscreens.test'], ['Jordan Park', 'jordan@demo.churchscreens.test']] as const) {
    const inv = await admin.post('/api/v1/members/invitations', { email, role: 'editor' });
    const token = new URL(inv.link).pathname.split('/').pop(); // /invite/<token>
    const c = new Client(name);
    await c.post('/api/v1/auth/invite/accept', { token, name, password: PASSWORD });
    editors.push(c);
  }
  const [sarah, jordan] = editors;
  console.log('✓ editors');

  const upload = async (c: Client, name: string, png: Buffer, tags = '') => {
    const fd = new FormData(); fd.append('name', name); if (tags) fd.append('tags', tags);
    fd.append('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png');
    return (await c.call('POST', '/api/v1/assets', undefined, fd)) as { id: string };
  };
  const A = {
    xmas: await upload(admin, 'christmas-eve.png', await art({ bg: '#12382F', kicker: 'Join us', title: 'Christmas Eve Services', sub: '4:00 & 6:00 PM' }), 'lobby'),
    xmas2: await upload(sarah, 'christmas-eve-v2.png', await art({ bg: '#12382F', kicker: 'Join us', title: 'Christmas Eve Services', sub: '4:00, 6:00 & 11:00 PM Candlelight' }), 'lobby,candlelight'),
    vbs: await upload(jordan, 'vbs-2027.png', await art({ bg: '#5E3A06', kicker: 'Serve this summer', title: 'VBS 2027 Volunteer Sign-up', sub: 'Pick up a card at the welcome desk', accent: '#FAE6C1' })),
    coats: await upload(sarah, 'winter-coat-drive.png', await art({ bg: '#3C1F33', kicker: 'Drop-off in the lobby', title: 'Winter Coat Drive', sub: 'Through January 31', accent: '#DDB3CF' })),
    mens: await upload(admin, 'mens-breakfast.png', await art({ bg: '#1D5C4D', kicker: 'Saturdays · 8:00 AM', title: 'Men’s Breakfast', sub: 'Fellowship Hall' })),
    toys: await upload(admin, 'toy-drive.png', await art({ bg: '#6B3A5B', kicker: 'Through Dec 20', title: 'Toy Drive Drop-off', sub: 'Unwrapped toys, under the tree', accent: '#F2C26E' })),
    here: await upload(admin, 'new-here.png', await art({ bg: '#0C2620', kicker: 'Welcome', title: 'New Here? Connect Card', sub: 'We would love to meet you' }), 'lobby,welcome'),
    youth: await upload(admin, 'youth-lock-in.png', await art({ bg: '#A86A10', kicker: 'Jan 16 · 7:00 PM', title: 'Youth Lock-in', sub: 'Grades 6–12', accent: '#FDF5E6' })),
    fall: await upload(admin, 'fall-festival.png', await art({ bg: '#4A5650', kicker: 'Oct 25', title: 'Fall Festival', sub: 'Thank you for coming', accent: '#C3C9BF' })),
  };
  // Wait for the worker to finish processing.
  for (let i = 0; i < 60; i++) { const list = await admin.get('/api/v1/assets'); if (list.items.every((a: any) => a.status === 'ready')) break; await new Promise((r) => setTimeout(r, 500)); }
  console.log('✓ artwork processed');

  const day = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h + 5, mi)).toISOString(); // EST (UTC−5)
  const slide = async (c: Client, o: any) => c.post('/api/v1/slides', o);
  const xmas = await slide(admin, { assetId: A.xmas.id, title: 'Christmas Eve Services', kicker: 'Dec 24 · 4:00 & 6:00 PM', tags: ['lobby'], window: { startsAt: day(2026, 12, 1), endsAt: day(2026, 12, 24, 20) }, publish: true });
  const mens = await slide(admin, { assetId: A.mens.id, title: 'Men’s Breakfast', kicker: 'Saturdays · 8:00 AM', window: { daysOfWeek: [3, 4, 5, 6] }, publish: true });
  const toys = await slide(admin, { assetId: A.toys.id, title: 'Toy Drive Drop-off', kicker: 'Through Dec 20', window: { startsAt: day(2026, 11, 29), endsAt: day(2026, 12, 20, 23, 59) }, publish: true });
  const here = await slide(admin, { assetId: A.here.id, title: 'New Here? Connect Card', kicker: 'Welcome', tags: ['lobby', 'welcome'], window: {}, publish: true });
  await slide(admin, { assetId: A.youth.id, title: 'Youth Lock-in', kicker: 'Jan 16 · 7:00 PM', window: { startsAt: day(2026, 1 + 0, 3) .replace('2026', '2027'), endsAt: day(2027, 1, 16, 19) } });
  const fall = await slide(admin, { assetId: A.fall.id, title: 'Fall Festival', kicker: 'Oct 25', window: { startsAt: day(2026, 10, 1), endsAt: day(2026, 10, 25, 21) }, publish: true });
  await admin.post(`/api/v1/slides/${fall.id}/archive`);
  await slide(jordan, { assetId: A.vbs.id, title: 'VBS 2027 Volunteer Sign-up', kicker: 'Serve this summer', window: { startsAt: day(2027, 1, 4), endsAt: day(2027, 3, 28, 23, 59), daysOfWeek: [0] }, submit: true });
  await slide(sarah, { assetId: A.coats.id, title: 'Winter Coat Drive', kicker: 'Drop-off in the lobby', tags: ['lobby'], window: { startsAt: day(2026, 12, 27), endsAt: day(2027, 1, 31, 23, 59) }, submit: true });
  // Sarah edits the live Christmas Eve slide; the live version keeps playing until Noah approves.
  await sarah.patch(`/api/v1/slides/${xmas.id}`, { assetId: A.xmas2.id, window: { startsAt: day(2026, 12, 1), endsAt: day(2026, 12, 24, 23, 59) }, tags: ['lobby', 'candlelight'] });
  await sarah.post(`/api/v1/slides/${xmas.id}/submit`);
  console.log('✓ slides');

  const pl = async (name: string, items: any[], extra: any = {}) => admin.post('/api/v1/playlists', { name, items, ...extra });
  const welcome = await pl('Welcome loop', [{ kind: 'slide', slideId: here.id }, { kind: 'slide', slideId: mens.id }], { isOrgDefault: true });
  const pre = await pl('Pre-service loop', [{ kind: 'slide', slideId: xmas.id }, { kind: 'slide', slideId: toys.id }, { kind: 'slide', slideId: here.id }]);
  const weekday = await pl('Weekday loop', [{ kind: 'slide', slideId: xmas.id }, { kind: 'slide', slideId: mens.id }, { kind: 'slide', slideId: here.id }]);
  const midweek = await pl('Midweek loop', [{ kind: 'tag', tag: 'lobby' }]);
  const menspl = await pl('Men’s Breakfast loop', [{ kind: 'slide', slideId: mens.id }]);
  const xmaspl = await pl('Christmas Eve loop', [{ kind: 'slide', slideId: xmas.id }]);
  const youthpl = await pl('Youth loop', [{ kind: 'slide', slideId: here.id }]);
  console.log('✓ playlists');

  const mkScreen = async (name: string, nonce: string, platform = 'macos', model = 'Mac mini (M2)') => {
    const start = await fetch(BASE + '/device/v1/pair/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ platform, model, nonce, agentVersion: '1.0.0', capabilities: ['hls', 'max4k'] }) }).then((r) => r.json());
    const screen = await admin.post('/api/v1/screens/pair', { code: start.code, screen: { name, defaultPlaylistId: welcome.id, frameRate: 30 } });
    const polled = await fetch(BASE + `/device/v1/pair/poll?nonce=${nonce}`).then((r) => r.json());
    return { screen, token: polled.token as string };
  };
  const lobby = await mkScreen('Lobby', crypto.randomBytes(16).toString('hex'));
  const hall = await mkScreen('Fellowship Hall', crypto.randomBytes(16).toString('hex'));
  const yroom = await mkScreen('Youth Room', crypto.randomBytes(16).toString('hex'));
  console.log('✓ screens paired');

  const wk = (id: string, days: number[], start: string, end: string, playlistId: string) => ({ id, daysOfWeek: days, start, end, playlistId });
  await admin.post('/api/v1/schedules', { targetType: 'screen', targetId: lobby.screen.id, kind: 'weekly', name: 'Lobby weekly', weeklyBlocks: [
    wk('l1', [0], '07:30', '10:15', pre.id), wk('l2', [0], '16:30', '18:00', pre.id), wk('l3', [1, 2, 3, 4], '08:00', '17:00', weekday.id), wk('l4', [3], '18:00', '19:30', midweek.id), wk('l5', [6], '07:00', '10:00', menspl.id)] });
  await admin.post('/api/v1/schedules', { targetType: 'screen', targetId: lobby.screen.id, kind: 'oneTime', name: 'Lobby one-time', oneTimeBlocks: [
    { id: 'o1', name: 'Christmas Eve', startsAt: day(2026, 12, 24, 15), endsAt: day(2026, 12, 24, 20), playlistId: xmaspl.id },
    { id: 'o2', name: 'New Year’s Eve Service', startsAt: day(2026, 12, 31, 18), endsAt: day(2026, 12, 31, 21), playlistId: pre.id }] });
  await admin.post('/api/v1/schedules', { targetType: 'screen', targetId: hall.screen.id, kind: 'weekly', name: 'Hall weekly', weeklyBlocks: [wk('h1', [1, 2, 3, 4, 5], '08:00', '17:00', weekday.id), wk('h2', [6], '07:00', '10:00', menspl.id)] });
  await admin.post('/api/v1/schedules', { targetType: 'screen', targetId: yroom.screen.id, kind: 'weekly', name: 'Youth weekly', weeklyBlocks: [wk('y1', [3, 0], '17:30', '21:00', youthpl.id)] });
  console.log('✓ schedules');

  // The Lobby and Fellowship Hall players check in; the Youth Room went quiet two hours ago.
  const hb = (token: string, nowPlaying: any, temp = 'nominal') => fetch(BASE + '/device/v1/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ agentVersion: '1.0.0', nowPlaying, cache: { usedBytes: 41_000_000, freeBytes: 210_000_000_000 }, health: { thermal: temp, ndi: true, fps: 30 } }) });
  await hb(lobby.token, { title: 'Christmas Eve Services', playlist: 'Pre-service loop' });
  await hb(hall.token, { title: 'Men’s Breakfast', playlist: 'Weekday loop' });
  await hb(yroom.token, null);
  const mc = new MongoClient(MONGO); await mc.connect();
  await mc.db().collection('screens').updateOne({ name: 'Youth Room' }, { $set: { lastSeen: new Date(Date.now() - 2 * 3600_000), status: 'offline' } });
  await mc.close();
  console.log('✓ heartbeats\n\nSign in: noah@demo.churchscreens.test / ' + PASSWORD);
  console.log('Device tokens (Lobby):', lobby.token);
}
main().catch((e) => { console.error(e); process.exit(1); });

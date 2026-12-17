import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { ROLE_RANK } from '@churchscreens/shared';
import type { Ctx } from '../context.js';
import type { BusEvent } from '../events.js';
import { authenticate, resolveOrg } from '../http.js';

/** Admin live updates: screen status, processing progress, data changes. Cookie-authenticated, filtered to one org. */
export async function adminWsRoutes(app: FastifyInstance, ctx: Ctx) {
  const clients = new Set<{ ws: WebSocket; orgId: string; admin: boolean }>();
  ctx.events.on((e: BusEvent) => {
    if (!e.orgId) return;
    for (const c of clients) {
      if (c.orgId !== e.orgId) continue;
      if (e.type === 'command' || e.type === 'device.revoked' || e.type === 'manifest.changed') continue;
      try { c.ws.send(JSON.stringify(e)); } catch { /* closed */ }
    }
  });
  app.get('/events', { websocket: true }, async (socket, req) => {
    try {
      const a = await authenticate(app, ctx, req);
      if (!a) throw new Error('unauthenticated');
      const org = await resolveOrg(ctx, (req.query as any)?.org);
      const m = await ctx.d.c.memberships.findOne({ userId: a.user._id, orgId: org._id });
      if (!m) throw new Error('forbidden');
      const c = { ws: socket, orgId: String(org._id), admin: ROLE_RANK[m.role] >= ROLE_RANK.admin };
      clients.add(c);
      socket.send(JSON.stringify({ type: 'hello' }));
      socket.on('close', () => clients.delete(c));
      socket.on('error', () => clients.delete(c));
    } catch { socket.close(4401, 'unauthorized'); }
  });
}

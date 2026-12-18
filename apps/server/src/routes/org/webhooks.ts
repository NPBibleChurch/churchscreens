import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_IDS } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import type { WebhookDoc } from '../../db.js';
import { HttpError, bad, guard } from '../../http.js';
import { audit } from '../../audit.js';
import { IdParam, getOwned } from './util.js';
import { encryptSecret, keyHint } from '../../services/secrets.js';
import { assertPublicUrl } from '../../services/snapshot.js';
import { deliver } from '../../services/webhooks.js';

const MAX_HOOKS = 10;

export async function webhookRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const admin = guard(app, ctx, 'admin');
  const json = (h: WebhookDoc) => ({ id: String(h._id), name: h.name, format: h.format, urlHint: h.urlHint, events: h.events, enabled: h.enabled, signed: h.format === 'json' && !!h.secretEnc,
    lastDelivery: h.lastDelivery ? { at: h.lastDelivery.at.toISOString(), ok: h.lastDelivery.ok, status: h.lastDelivery.status ?? null, error: h.lastDelivery.error ?? null } : null, createdAt: h.createdAt.toISOString() });
  const hintOf = (u: string) => { try { const x = new URL(u); return `${x.host}/…${u.slice(-4)}`; } catch { return '…'; } };
  const checkUrl = async (u: string) => {
    const url = await assertPublicUrl(u, ctx.cfg.ALLOW_PRIVATE_URLS).catch((e) => { throw new HttpError(422, String(e.message), 'bad_url'); });
    if (url.protocol !== 'https:' && !ctx.cfg.ALLOW_PRIVATE_URLS) throw new HttpError(422, 'Use an https address.', 'bad_url');
  };
  const Events = z.array(z.enum(WEBHOOK_EVENT_IDS)).min(1, 'Choose at least one thing to announce.').max(WEBHOOK_EVENT_IDS.length);

  r.get('/webhooks', { preHandler: admin }, async (req) => {
    const hooks = await ctx.d.c.webhooks.find({ orgId: req.oa!.org._id }).sort({ createdAt: 1 }).toArray();
    return { events: WEBHOOK_EVENTS, items: hooks.map(json) };
  });

  r.post('/webhooks', { preHandler: admin, schema: { body: z.object({ name: z.string().trim().min(1).max(60), format: z.enum(['slack', 'json']), url: z.string().trim().url().max(2000), events: Events }) } }, async (req, reply) => {
    const oa = req.oa!; const b = req.body;
    if ((await ctx.d.c.webhooks.countDocuments({ orgId: oa.org._id })) >= MAX_HOOKS) throw bad(`You can have up to ${MAX_HOOKS} webhooks.`);
    await checkUrl(b.url);
    const secret = b.format === 'json' ? `whsec_${crypto.randomBytes(24).toString('base64url')}` : null;
    const doc: WebhookDoc = { _id: new ObjectId(), orgId: oa.org._id, name: b.name, format: b.format, urlEnc: encryptSecret(ctx.cfg.SESSION_SECRET, b.url), urlHint: hintOf(b.url), secretEnc: secret ? encryptSecret(ctx.cfg.SESSION_SECRET, secret) : null,
      events: [...new Set(b.events)], enabled: true, lastDelivery: null, createdBy: oa.actor.userId, createdAt: new Date() };
    await ctx.d.c.webhooks.insertOne(doc);
    await audit(ctx, oa.org._id, oa.actor, 'webhook.create', { type: 'webhook', id: String(doc._id), name: doc.name }, { format: b.format, events: doc.events });
    reply.code(201);
    return { ...json(doc), secret }; // shown once
  });

  r.patch('/webhooks/:id', { preHandler: admin, schema: { params: IdParam, body: z.object({ name: z.string().trim().min(1).max(60).optional(), url: z.string().trim().url().max(2000).optional(), events: Events.optional(), enabled: z.boolean().optional() }) } }, async (req) => {
    const oa = req.oa!; const h = await getOwned(ctx.d.c.webhooks, req.params.id, oa, 'That webhook'); const b = req.body; const set: any = {};
    if (b.name) set.name = b.name; if (b.events) set.events = [...new Set(b.events)]; if (b.enabled !== undefined) set.enabled = b.enabled;
    if (b.url) { await checkUrl(b.url); set.urlEnc = encryptSecret(ctx.cfg.SESSION_SECRET, b.url); set.urlHint = hintOf(b.url); }
    await ctx.d.c.webhooks.updateOne({ _id: h._id }, { $set: set });
    await audit(ctx, oa.org._id, oa.actor, 'webhook.update', { type: 'webhook', id: String(h._id), name: h.name }, { ...b, url: b.url ? '(changed)' : undefined });
    return json((await ctx.d.c.webhooks.findOne({ _id: h._id }))!);
  });

  r.delete('/webhooks/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const h = await getOwned(ctx.d.c.webhooks, req.params.id, oa, 'That webhook');
    await ctx.d.c.webhooks.deleteOne({ _id: h._id });
    await audit(ctx, oa.org._id, oa.actor, 'webhook.delete', { type: 'webhook', id: String(h._id), name: h.name });
    return { ok: true };
  });

  /** Sends a sample message right now and reports what the other end said. */
  r.post('/webhooks/:id/test', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const h = await getOwned(ctx.d.c.webhooks, req.params.id, oa, 'That webhook');
    const res = await deliver(ctx, String(h._id), 'slide.submitted', { title: 'Spring Picnic', by: oa.actor.name, path: '/slides' }, { test: true });
    return { ok: res.ok, status: res.status ?? null, error: res.error ?? null };
  });
}

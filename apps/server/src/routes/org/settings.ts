import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { Role, ROLE_RANK, relativeTime, humanDateTime, formatWindow } from '@churchscreens/shared';
import { segmentAt, entryAt } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import { HttpError, bad, forbidden, guard, isAdmin, notFound } from '../../http.js';
import { ser } from '../../db.js';
import { audit } from '../../audit.js';
import { hashToken, randomToken } from '../../security.js';
import { IdParam, changed, orgStorageBytes, toOid, blobUrl } from './util.js';
import { screenJson } from './screens.js';
import { loadAi } from './ai.js';
import { pcoView } from './pco.js';
import { DEFAULT_DIGEST, buildDigest } from '../../services/digest.js';

export async function settingsRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const admin = guard(app, ctx, 'admin'); const owner = guard(app, ctx, 'owner');
  const orgJson = (o: any, role: string) => ({ id: String(o._id), name: o.name, slug: o.slug, timezone: o.timezone, settings: { ...o.settings, ai: { configured: !!loadAi(ctx, o) }, pco: pcoView(ctx, o), digest: { ...DEFAULT_DIGEST, ...(o.settings.digest ?? {}) } }, quotas: ctx.cfg.SELF_HOSTED ? undefined : o.quotas ?? {}, role });

  r.get('/org', { preHandler: any }, async (req) => orgJson(req.oa!.org, req.oa!.role));
  r.patch('/org', { preHandler: admin, schema: { body: z.object({
    name: z.string().trim().min(2).max(120).optional(), timezone: z.string().optional(),
    settings: z.object({ defaultSlideDurationSec: z.number().int().min(1).max(600).optional(), archiveAfterDays: z.number().int().min(0).max(3650).optional(), defaultPlaylistId: z.string().nullable().optional(), maxUploadMb: z.number().int().min(1).max(51200).optional(),
      digest: z.object({ enabled: z.boolean(), day: z.number().int().min(0).max(6), hour: z.number().int().min(0).max(23) }).optional() }).optional(),
  }) } }, async (req) => {
    const { org, actor } = req.oa!; const b = req.body; const set: any = {};
    if (b.name) set.name = b.name;
    if (b.timezone) { try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { throw bad('That time zone is not recognized.'); } set.timezone = b.timezone; }
    for (const [k, v] of Object.entries(b.settings ?? {})) if (v !== undefined && k !== 'digest') set[`settings.${k}`] = v;
    if (b.settings?.digest) {
      // Turning the digest on starts the clock now, so it does not fire for a time that has already passed this week.
      const prev = (await ctx.d.c.orgs.findOne({ _id: org._id }))?.settings.digest; // fresh: the worker updates lastSentAt
      set['settings.digest'] = { ...b.settings.digest, lastSentAt: prev?.enabled ? prev.lastSentAt ?? null : new Date() };
    }
    if (Object.keys(set).length) await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: set });
    await audit(ctx, org._id, actor, 'org.update', { type: 'org', id: String(org._id), name: org.name }, b);
    changed(ctx, req.oa!, 'org');
    const fresh = (await ctx.d.c.orgs.findOne({ _id: org._id }))!;
    return orgJson(fresh, req.oa!.role);
  });

  /** Sends the digest to the signed-in admin only, so they can see what it looks like. */
  r.post('/digest/test', { preHandler: admin }, async (req) => {
    const { org, actor } = req.oa!;
    const me = await ctx.d.c.users.findOne({ _id: toOid(actor.userId) });
    if (!me) throw notFound('Your account');
    const { subject, content } = await buildDigest(ctx, org);
    await ctx.mail.send(me.email, `[Test] ${subject}`, content);
    return { ok: true, to: me.email };
  });

  // --- Locations ---
  r.get('/locations', { preHandler: any }, async (req) => {
    const locs = await ctx.d.c.locations.find({ orgId: req.oa!.org._id }).sort({ name: 1 }).toArray();
    const mine = req.oa!.locationIds;
    return ser(locs.filter((l) => !mine || mine.includes(String(l._id))));
  });
  const LocInput = z.object({ name: z.string().trim().min(1).max(80), timezone: z.string().optional().nullable() });
  r.post('/locations', { preHandler: admin, schema: { body: LocInput } }, async (req) => {
    const doc = { _id: new ObjectId(), orgId: req.oa!.org._id, name: req.body.name, timezone: req.body.timezone ?? null, createdAt: new Date() };
    await ctx.d.c.locations.insertOne(doc);
    await audit(ctx, doc.orgId, req.oa!.actor, 'location.create', { type: 'location', id: String(doc._id), name: doc.name });
    changed(ctx, req.oa!, 'location');
    return ser(doc);
  });
  r.patch('/locations/:id', { preHandler: admin, schema: { params: IdParam, body: LocInput.partial() } }, async (req) => {
    const set: any = {}; if (req.body.name) set.name = req.body.name; if (req.body.timezone !== undefined) set.timezone = req.body.timezone;
    const res = await ctx.d.c.locations.findOneAndUpdate({ _id: toOid(req.params.id), orgId: req.oa!.org._id }, { $set: set }, { returnDocument: 'after' });
    if (!res) throw notFound('That location');
    changed(ctx, req.oa!, 'location');
    return ser(res);
  });
  r.delete('/locations/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const id = req.params.id;
    if (await ctx.d.c.screens.findOne({ orgId: req.oa!.org._id, locationId: id })) throw new HttpError(409, 'Move or remove the screens in this location first.', 'in_use');
    await ctx.d.c.locations.deleteOne({ _id: toOid(id), orgId: req.oa!.org._id });
    changed(ctx, req.oa!, 'location');
    return { ok: true };
  });

  // --- Members and invitations ---
  r.get('/members', { preHandler: admin }, async (req) => {
    const ms = await ctx.d.c.memberships.find({ orgId: req.oa!.org._id }).toArray();
    const users = await ctx.d.c.users.find({ _id: { $in: ms.map((m) => m.userId) } }).toArray();
    const invites = await ctx.d.c.invitations.find({ orgId: req.oa!.org._id, acceptedAt: { $exists: false }, expiresAt: { $gt: new Date() } }).toArray();
    return {
      members: ms.map((m) => { const u = users.find((x) => String(x._id) === String(m.userId))!; return { userId: String(m.userId), name: u.name, email: u.email, role: m.role, locationIds: m.locationIds ?? [], lastLoginAt: u.lastLoginAt?.toISOString() ?? null }; }),
      invitations: invites.map((i) => ({ id: String(i._id), email: i.email, role: i.role, expiresAt: i.expiresAt.toISOString() })),
    };
  });
  r.post('/members/invitations', { preHandler: admin, schema: { body: z.object({ email: z.string().email(), role: Role, locationIds: z.array(z.string()).optional() }) } }, async (req) => {
    const { org, actor, role } = req.oa!; const b = req.body;
    if (b.role === 'owner' && role !== 'owner') throw forbidden('Only an owner can invite another owner.');
    const email = b.email.toLowerCase();
    const token = randomToken(32);
    await ctx.d.c.invitations.insertOne({ _id: new ObjectId(), orgId: org._id, email, role: b.role, locationIds: b.locationIds, tokenHash: hashToken(token), invitedBy: new ObjectId(actor.userId), expiresAt: new Date(Date.now() + 7 * 86400_000), createdAt: new Date() });
    const link = `${ctx.cfg.PUBLIC_URL}/invite/${token}`;
    await ctx.mail.send(email, `${actor.name} invited you to ${org.name} on ChurchScreens`, { preheader: `Join ${org.name} on ChurchScreens.`, heading: `You’re invited to ${org.name}`, paragraphs: [`{b}${actor.name}{/b} invited you to help with the screens at {b}${org.name}{/b} as ${b.role === 'admin' ? 'an' : 'a'} ${b.role}.`], details: [{ label: 'Church', value: org.name }, { label: 'Your role', value: b.role[0].toUpperCase() + b.role.slice(1) }], button: { label: 'Accept the invitation', url: link }, footnote: 'This invitation expires in 7 days. If you weren’t expecting it, you can ignore this email.' });
    await audit(ctx, org._id, actor, 'member.invite', { type: 'user', name: email }, { role: b.role });
    return { ok: true, link: ctx.cfg.NODE_ENV === 'production' ? undefined : link };
  });
  r.delete('/members/invitations/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => { await ctx.d.c.invitations.deleteOne({ _id: toOid(req.params.id), orgId: req.oa!.org._id }); return { ok: true }; });
  r.patch('/members/:userId', { preHandler: admin, schema: { params: z.object({ userId: z.string() }), body: z.object({ role: Role.optional(), locationIds: z.array(z.string()).optional() }) } }, async (req) => {
    const { org, actor, role } = req.oa!; const uid = toOid(req.params.userId);
    const m = await ctx.d.c.memberships.findOne({ orgId: org._id, userId: uid });
    if (!m) throw notFound('That member');
    if ((m.role === 'owner' || req.body.role === 'owner') && role !== 'owner') throw forbidden('Only an owner can change an owner.');
    if (m.role === 'owner' && req.body.role && req.body.role !== 'owner' && (await ctx.d.c.memberships.countDocuments({ orgId: org._id, role: 'owner' })) <= 1) throw bad('There must be at least one owner.');
    const set: any = {}; if (req.body.role) set.role = req.body.role; if (req.body.locationIds) set.locationIds = req.body.locationIds;
    await ctx.d.c.memberships.updateOne({ _id: m._id }, { $set: set });
    await audit(ctx, org._id, actor, 'member.update', { type: 'user', id: req.params.userId }, req.body);
    return { ok: true };
  });
  r.delete('/members/:userId', { preHandler: any, schema: { params: z.object({ userId: z.string() }) } }, async (req) => {
    const { org, actor, role } = req.oa!;
    const uid = req.params.userId === 'me' ? actor.userId : req.params.userId;
    if (uid !== actor.userId && ROLE_RANK[role] < ROLE_RANK.admin) throw forbidden();
    const m = await ctx.d.c.memberships.findOne({ orgId: org._id, userId: toOid(uid) });
    if (!m) throw notFound('That member');
    if (m.role === 'owner' && (await ctx.d.c.memberships.countDocuments({ orgId: org._id, role: 'owner' })) <= 1) throw bad('An organization needs at least one owner.');
    if (uid === actor.userId && ctx.cfg.SELF_HOSTED) throw bad('You cannot leave a self-hosted server. Ask another owner to remove you.');
    if (m.role === 'owner' && role !== 'owner') throw forbidden('Only an owner can remove an owner.');
    await ctx.d.c.memberships.deleteOne({ _id: m._id });
    await audit(ctx, org._id, actor, 'member.remove', { type: 'user', id: uid });
    return { ok: true };
  });

  // --- API tokens ---
  r.get('/tokens', { preHandler: admin }, async (req) => {
    const ts = await ctx.d.c.apiTokens.find({ orgId: req.oa!.org._id }).sort({ createdAt: -1 }).toArray();
    return ts.map((t) => ({ id: String(t._id), name: t.name, prefix: t.prefix, role: t.role, createdAt: t.createdAt.toISOString(), lastUsedAt: t.lastUsedAt?.toISOString() ?? null }));
  });
  r.post('/tokens', { preHandler: admin, schema: { body: z.object({ name: z.string().trim().min(1).max(60), role: Role.default('editor') }) } }, async (req) => {
    const { org, actor, role } = req.oa!;
    if (ROLE_RANK[req.body.role] > ROLE_RANK[role]) throw forbidden('A token cannot have more access than you do.');
    const token = `cspat_${randomToken(24)}`;
    const doc = { _id: new ObjectId(), orgId: org._id, userId: new ObjectId(actor.userId), name: req.body.name, tokenHash: hashToken(token), prefix: token.slice(0, 12), role: req.body.role, createdAt: new Date() };
    await ctx.d.c.apiTokens.insertOne(doc);
    await audit(ctx, org._id, actor, 'token.create', { type: 'token', id: String(doc._id), name: doc.name });
    return { id: String(doc._id), name: doc.name, role: doc.role, token }; // shown once
  });
  r.delete('/tokens/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    await ctx.d.c.apiTokens.deleteOne({ _id: toOid(req.params.id), orgId: req.oa!.org._id });
    await audit(ctx, req.oa!.org._id, req.oa!.actor, 'token.revoke', { type: 'token', id: req.params.id });
    return { ok: true };
  });

  // --- Storage and audit ---
  r.get('/storage', { preHandler: any }, async (req) => {
    const { total, byKind } = await orgStorageBytes(ctx, req.oa!.org._id);
    const counts = await ctx.d.c.assets.aggregate<{ _id: string; n: number }>([{ $match: { orgId: req.oa!.org._id } }, { $group: { _id: '$type', n: { $sum: 1 } } }]).toArray();
    return { usedBytes: total, byKind, assetCounts: Object.fromEntries(counts.map((c) => [c._id, c.n])), quotaBytes: ctx.cfg.SELF_HOSTED ? null : req.oa!.org.quotas?.storageBytes ?? null, driver: ctx.storage.driver };
  });
  r.get('/audit', { preHandler: admin, schema: { querystring: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }) } }, async (req) => {
    const rows = await ctx.d.c.auditLog.find({ orgId: req.oa!.org._id }).sort({ at: -1 }).limit(req.query.limit).toArray();
    return ser(rows);
  });

  // --- Dashboard ---
  r.get('/dashboard', { preHandler: any }, async (req) => {
    const { org, role } = req.oa!; const now = new Date();
    const tz = org.timezone;
    const screens = (await ctx.d.c.screens.find({ orgId: org._id }).sort({ name: 1 }).toArray()).filter((s) => !req.oa!.locationIds || (s.locationId && req.oa!.locationIds.includes(s.locationId)));
    const locations = await ctx.d.c.locations.find({ orgId: org._id }).toArray();
    const screenRows = await Promise.all(screens.map((s) => screenJson(ctx, s, { locations, now })));
    const slides = await ctx.d.c.slides.find({ orgId: org._id }).toArray();
    const playlists = await ctx.d.c.playlists.find({ orgId: org._id }).toArray();
    const published = slides.filter((s) => s.status === 'published' && !s.pausedAt);
    const pausedCount = slides.filter((s) => s.status === 'published' && s.pausedAt).length;
    const pendingNew = slides.filter((s) => s.status === 'pending');
    const pendingEdits = slides.filter((s) => s.status === 'published' && s.pendingRevision?.submittedAt);
    const queue = [...pendingNew.map((s) => ({ s, kind: 'new' as const, at: s.submittedAt ?? s.updatedAt, by: s.submittedBy })), ...pendingEdits.map((s) => ({ s, kind: 'edit' as const, at: s.pendingRevision!.submittedAt!, by: s.pendingRevision!.submittedBy }))].sort((a, b) => +a.at - +b.at);
    const users = await ctx.d.c.users.find({ _id: { $in: queue.map((q) => q.by).filter(Boolean).map((i) => new ObjectId(i!)) } }).toArray();
    const nameOf = (id?: string | null) => { const u = users.find((x) => String(x._id) === id); return u ? `${u.name.split(' ')[0]} ${u.name.split(' ')[1]?.[0] ? u.name.split(' ')[1][0] + '.' : ''}`.trim() : 'Someone'; };
    const assetIds = [...new Set(queue.flatMap((q) => [q.s.assetId, q.s.pendingRevision?.assetId].filter(Boolean) as string[]))].map((i) => new ObjectId(i));
    const posters = await ctx.d.c.renditions.find({ assetId: { $in: assetIds }, kind: 'poster' }).toArray();
    const weekEnd = now.getTime() + 7 * 86400_000;
    const expiring = published.map((s) => ({ s, end: (s.window as any)?.endsAt ? Date.parse((s.window as any).endsAt) : null })).filter((x) => x.end && x.end > now.getTime() && x.end < weekEnd).sort((a, b) => a.end! - b.end!);
    const online = screenRows.filter((s) => s.status === 'online').length;
    const paired = screenRows.filter((s) => s.status !== 'unpaired').length;
    const offlineNames = screenRows.filter((s) => s.status === 'offline');
    const usedIn = new Set(playlists.flatMap((p) => p.items.filter((i) => i.kind === 'slide').map((i: any) => i.slideId)));
    void usedIn;
    return {
      org: { name: org.name, timezone: tz },
      now: now.toISOString(),
      stats: {
        screensOnline: { online, total: paired, note: offlineNames.length ? `${offlineNames[0].name} offline for ${relativeTime(offlineNames[0].lastSeen, now.getTime()).replace(' ago', '')}` : paired ? 'All screens checking in' : 'No screens paired yet' },
        pending: { count: queue.length, note: queue.length ? `Oldest submitted ${relativeTime(queue[0].at, now.getTime())}` : 'Nothing waiting' },
        liveSlides: { count: published.length, note: `Across ${playlists.length} playlist${playlists.length === 1 ? '' : 's'}${pausedCount ? ` · ${pausedCount} paused` : ''}` },
        expiring: { count: expiring.length, note: expiring.slice(0, 2).map((e) => e.s.title).join(', ') || 'Nothing ending soon' },
      },
      screens: screenRows,
      approvals: isAdmin(role) ? queue.map((q) => ({ slideId: String(q.s._id), title: q.s.pendingRevision?.title ?? q.s.title, kind: q.kind, by: nameOf(q.by), at: q.at.toISOString(), meta: `${q.kind === 'edit' ? 'Edit to a live slide' : 'New slide'} · ${nameOf(q.by)} · ${relativeTime(q.at, now.getTime())}`, posterUrl: (() => { const p = posters.find((x) => String(x.assetId) === (q.s.pendingRevision?.assetId ?? q.s.assetId)); return p ? blobUrl(ctx, p.sha256) : null; })() })) : [],
      expiringSlides: expiring.map((e) => ({ slideId: String(e.s._id), title: e.s.title, when: `Ends ${humanDateTime(e.end!, tz)}`, endsAt: new Date(e.end!).toISOString(), window: formatWindow(e.s.window as any, tz) })),
    };
  });
  void segmentAt; void entryAt;
}

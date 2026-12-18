import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../context.js';
import type { OrgDoc, SlideDoc } from '../db.js';
import type { OrgAuth } from '../http.js';
import { HttpError, bad } from '../http.js';
import { createAssetFromFile, purgeAsset } from './org/assets.js';
import { emitHook } from '../services/webhooks.js';
import { audit } from '../audit.js';

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const MAX_MB = 25; const MAX_WAITING = 25;
const NOBODY = '000000000000000000000000';
const clean = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const when = (v: string) => { if (!v) return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Public routes: no account needed. The link itself is the credential, and every submission still waits for an admin. */
export async function submitRoutes(app: FastifyInstance, ctx: Ctx) {
  const find = async (token: string): Promise<OrgDoc> => {
    const org = /^[\w-]{16,64}$/.test(token) ? await ctx.d.c.orgs.findOne({ 'settings.submissions.token': token, 'settings.submissions.enabled': true, suspended: { $ne: true } } as any) : null;
    if (!org) throw new HttpError(404, 'This link is not active. Ask the church for a new one.', 'not_found');
    return org;
  };

  app.get('/submit/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const org = await find((req.params as any).token); const s = org.settings.submissions!;
    reply.header('Cache-Control', 'no-store');
    return { church: org.name, instructions: s.instructions ?? '', requireEmail: s.requireEmail ?? true, maxMb: Math.min(MAX_MB, org.settings.maxUploadMb), timezone: org.timezone };
  });

  app.post('/submit/:token', { config: { rateLimit: { max: ctx.cfg.NODE_ENV === 'test' ? 10_000 : 8, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const org = await find((req.params as any).token); const cfg = org.settings.submissions!;
    if (!req.isMultipart()) throw bad('Send the form as a file upload.');
    const limit = Math.min(MAX_MB, org.settings.maxUploadMb) * 1024 * 1024;
    const f: Record<string, string> = {}; let saved: { tmpPath: string; filename: string; mime?: string } | null = null;
    await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true });
    try {
      for await (const part of req.parts({ limits: { fileSize: limit, files: 1, fields: 12, fieldSize: 2000 } })) {
        if (part.type === 'field') f[part.fieldname] = String(part.value);
        else {
          const ext = path.extname(part.filename).toLowerCase();
          if (!IMAGE_EXT.has(ext)) { part.file.resume(); throw new HttpError(415, 'Please send a JPG, PNG, WebP or GIF picture.', 'unsupported'); }
          const tmpPath = path.join(ctx.cfg.tmpPathAbs, `sub-${crypto.randomBytes(8).toString('hex')}${ext}`);
          await pipeline(part.file, fs.createWriteStream(tmpPath));
          if (part.file.truncated) { await fsp.rm(tmpPath, { force: true }); throw new HttpError(413, `That picture is larger than ${Math.round(limit / 1048576)} MB.`, 'too_large'); }
          saved = { tmpPath, filename: part.filename, mime: part.mimetype };
        }
      }
      if (f.website) return reply.code(201).send({ ok: true }); // a field only bots fill in: pretend it worked
      const name = clean(f.name, 80); const title = clean(f.title, 100); const email = clean(f.email, 160).toLowerCase(); const notes = clean(f.notes, 500);
      if (!name) throw bad('Tell us your name.'); if (!title) throw bad('Give the slide a title.');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('That email address does not look right.');
      if (!email && (cfg.requireEmail ?? true)) throw bad('Add your email so we can tell you what happens.');
      if (!saved) throw bad('Choose a picture to send.');
      if ((await ctx.d.c.slides.countDocuments({ orgId: org._id, status: 'pending', submitter: { $ne: null } } as any)) >= MAX_WAITING) throw new HttpError(429, 'There are a lot of slides waiting for review right now. Please try again in a few days.', 'too_many');
      const startsAt = when(clean(f.startsAt, 40)); const endsAt = when(clean(f.endsAt, 40));
      if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) throw bad('The last day must be after the first day.');
      const oa = { org, role: 'editor', via: 'session', actor: { userId: NOBODY, name, kind: 'user' } } as unknown as OrgAuth;
      const asset = await createAssetFromFile(ctx, oa, { ...saved, name: title, tags: ['submitted'], quiet: true });
      if (asset.type !== 'image') { await purgeAsset(ctx, asset); throw new HttpError(415, 'Please send a picture.', 'unsupported'); }
      const now = new Date();
      const slide: SlideDoc = { _id: new ObjectId(), orgId: org._id, assetId: String(asset._id), title, kicker: null, durationSec: null, fit: 'cover', window: { ...(startsAt ? { startsAt } : {}), ...(endsAt ? { endsAt } : {}) }, tags: ['submitted'],
        status: 'pending', submittedBy: null, submittedAt: now, createdBy: 'submission', createdAt: now, updatedAt: now, submitter: { name, email: email || null, notes: notes || null } };
      await ctx.d.c.slides.insertOne(slide);
      await audit(ctx, org._id, { kind: 'system', name }, 'slide.submitLink', { type: 'slide', id: String(slide._id), name: title }, { by: name, email: email || undefined });
      emitHook(ctx, org, 'slide.submitted', { title, by: `${name} (submit link)`, path: `/slides/${slide._id}` });
      void (async () => {
        const ms = await ctx.d.c.memberships.find({ orgId: org._id, role: { $in: ['owner', 'admin'] } }).toArray();
        const us = await ctx.d.c.users.find({ _id: { $in: ms.map((m) => m.userId) } }).toArray();
        await ctx.mail.send(us.map((u) => u.email), `${name} sent in “${title}”`, { preheader: `“${title}” is waiting for your approval.`, heading: 'A slide was sent in', paragraphs: [`{b}${name}{/b}${email ? ` ({b}${email}{/b})` : ''} sent in {b}“${title}”{/b} through your submission link. It will not play until you approve it.`], ...(notes ? { quote: { label: `Note from ${name}`, text: notes } } : {}), button: { label: 'Review the slide', url: `${ctx.cfg.PUBLIC_URL}${ctx.cfg.SELF_HOSTED ? '' : `/o/${org.slug}`}/slides/${slide._id}` } });
      })().catch(() => {});
      void ctx.events.publish({ type: 'data.changed', orgId: String(org._id), entity: 'slide' });
      reply.code(201);
      return { ok: true };
    } finally { if (saved) await fsp.rm(saved.tmpPath, { force: true }); }
  });
}

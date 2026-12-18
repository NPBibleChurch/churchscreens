import { DateTime } from 'luxon';
import { ObjectId } from 'mongodb';
import { humanDateTime, relativeTime } from '@churchscreens/shared';
import type { Ctx } from '../context.js';
import type { OrgDoc, OrgSettings } from '../db.js';
import type { EmailContent } from '../emailTemplate.js';

export type DigestSettings = NonNullable<OrgSettings['digest']>;
export const DEFAULT_DIGEST: DigestSettings = { enabled: false, day: 1, hour: 7 };

/** The most recent moment, at or before `now`, that falls on the chosen weekday (0 = Sunday) and hour in the church's time zone. */
export function lastScheduled(now: DateTime, day: number, hour: number): DateTime {
  let t = now.set({ hour, minute: 0, second: 0, millisecond: 0 });
  t = t.minus({ days: ((now.weekday % 7) - day + 7) % 7 });
  return t > now ? t.minus({ days: 7 }) : t;
}

/** True when a digest should go out now: enabled, the scheduled time has passed, it has not been sent for it, and it is not long overdue. */
export function isDigestDue(d: DigestSettings | undefined, nowMs: number, tz: string): boolean {
  if (!d?.enabled) return false;
  const due = lastScheduled(DateTime.fromMillis(nowMs, { zone: tz }), d.day, d.hour);
  if (d.lastSentAt && d.lastSentAt.getTime() >= due.toMillis()) return false;
  // If the server was down through the scheduled time, wait for the next one rather than send a stale digest.
  return nowMs - due.toMillis() < 24 * 3600_000;
}

const WEEK = 7 * 86400_000;
const short = (name: string) => { const [a, b] = name.trim().split(/\s+/); return b ? `${a} ${b[0]}.` : a || 'Someone'; };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function digestUrl(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc) {
  const base = ctx.cfg.PUBLIC_URL.replace(/\/$/, '');
  return ctx.cfg.SELF_HOSTED ? `${base}/` : `${base}/o/${org.slug}/`;
}

export async function buildDigest(ctx: Ctx, org: OrgDoc, nowMs = Date.now()): Promise<{ subject: string; content: EmailContent }> {
  const { c } = ctx.d; const tz = org.timezone; const weekEnd = nowMs + WEEK; const since = new Date(nowMs - WEEK);
  const [screens, slides, failed, outages] = await Promise.all([
    c.screens.find({ orgId: org._id, status: { $ne: 'unpaired' } }).sort({ name: 1 }).toArray(),
    c.slides.find({ orgId: org._id, status: { $in: ['pending', 'published'] } }).toArray(),
    c.assets.find({ orgId: org._id, status: 'failed', updatedAt: { $gte: since } }).sort({ updatedAt: -1 }).toArray(),
    c.auditLog.find({ orgId: org._id, action: 'screen.offline', at: { $gte: since } }).toArray(),
  ]);

  const queue = [
    ...slides.filter((s) => s.status === 'pending').map((s) => ({ s, kind: 'New slide', at: s.submittedAt ?? s.updatedAt, by: s.submittedBy })),
    ...slides.filter((s) => s.status === 'published' && s.pendingRevision?.submittedAt).map((s) => ({ s, kind: 'Edit to a live slide', at: s.pendingRevision!.submittedAt!, by: s.pendingRevision!.submittedBy })),
  ].sort((a, b) => +a.at - +b.at);
  const ids = [...new Set(queue.map((q) => q.by).filter((x): x is string => !!x && ObjectId.isValid(x)))].map((i) => new ObjectId(i));
  const users = ids.length ? await c.users.find({ _id: { $in: ids } }).toArray() : [];
  const nameOf = (id?: string | null) => { const u = users.find((x) => String(x._id) === id); return u ? short(u.name) : 'Someone'; };

  const live = slides.filter((s) => s.status === 'published' && !s.pausedAt);
  const win = (s: (typeof slides)[number], k: 'startsAt' | 'endsAt') => { const v = (s.window as any)?.[k]; return v ? Date.parse(v) : null; };
  const ending = live.map((s) => ({ s, at: win(s, 'endsAt') })).filter((x): x is { s: typeof x.s; at: number } => x.at != null && x.at > nowMs && x.at < weekEnd).sort((a, b) => a.at - b.at);
  const starting = live.map((s) => ({ s, at: win(s, 'startsAt') })).filter((x): x is { s: typeof x.s; at: number } => x.at != null && x.at > nowMs && x.at < weekEnd).sort((a, b) => a.at - b.at);

  const online = screens.filter((s) => s.status === 'online').length;
  const offline = screens.filter((s) => s.status === 'offline');
  const outageCount = new Map<string, number>();
  for (const o of outages) { const n = o.entity?.name ?? 'A screen'; outageCount.set(n, (outageCount.get(n) ?? 0) + 1); }
  const trouble = [
    ...offline.map((s) => ({ label: s.name, note: `Offline now, last seen ${relativeTime(s.lastSeen, nowMs)}` })),
    ...[...outageCount].filter(([n]) => !offline.some((s) => s.name === n)).map(([n, k]) => ({ label: n, note: `Went quiet ${plural(k, 'time')} this week, back online now` })),
  ];

  const sections: NonNullable<EmailContent['sections']> = [];
  if (queue.length) sections.push({ title: 'Waiting for your approval', rows: queue.slice(0, 8).map((q) => ({ label: q.s.pendingRevision?.title ?? q.s.title, note: `${q.kind} · ${nameOf(q.by)} · ${relativeTime(q.at, nowMs)}` })) });
  if (ending.length) sections.push({ title: 'Ending in the next 7 days', rows: ending.slice(0, 8).map((x) => ({ label: x.s.title, note: `Ends ${humanDateTime(x.at, tz)}` })) });
  if (starting.length) sections.push({ title: 'Starting in the next 7 days', rows: starting.slice(0, 8).map((x) => ({ label: x.s.title, note: `Starts ${humanDateTime(x.at, tz)}` })) });
  if (trouble.length) sections.push({ title: 'Screens that needed attention', rows: trouble });
  if (failed.length) sections.push({ title: 'Media that could not be processed', rows: failed.slice(0, 5).map((a) => ({ label: a.name, note: a.error ?? 'Processing failed' })) });

  const attention = queue.length + trouble.length + failed.length;
  const summary = attention
    ? [queue.length && `${plural(queue.length, 'slide')} waiting for approval`, trouble.length && `${plural(trouble.length, 'screen')} that needed attention`, failed.length && `${plural(failed.length, 'file')} that failed to process`].filter(Boolean).join(', ') + '.'
    : 'Everything looks good. Every screen is checking in and nothing is waiting for you.';
  const content: EmailContent = {
    preheader: attention ? summary : 'Nothing needs your attention this week.',
    heading: 'Your weekly digest',
    paragraphs: [attention ? `Here is what needs a look at {b}${org.name}{/b}: ${summary}` : `{b}${org.name}{/b}: ${summary}`],
    details: [
      { label: 'Screens online', value: screens.length ? `${online} of ${screens.length}` : 'No screens paired yet' },
      { label: 'Live slides', value: String(live.length) },
      { label: 'Waiting for approval', value: String(queue.length) },
    ],
    sections,
    button: { label: 'Open the dashboard', url: digestUrl(ctx, org) },
    footnote: `You get this as an owner or admin of ${org.name}. An admin can turn it off under Settings, General.`,
  };
  return { subject: attention ? `Weekly digest: ${summary.replace(/\.$/, '')}` : 'Weekly digest: all clear', content };
}

/** Owners and admins of the org. */
export async function digestRecipients(ctx: Ctx, org: OrgDoc): Promise<string[]> {
  const ms = await ctx.d.c.memberships.find({ orgId: org._id, role: { $in: ['owner', 'admin'] } }).toArray();
  const users = await ctx.d.c.users.find({ _id: { $in: ms.map((m) => m.userId) } }).toArray();
  return users.map((u) => u.email);
}

/** Sends every digest that is due. Run every few minutes by the worker. */
export async function runDigests(ctx: Ctx, nowMs = Date.now()): Promise<number> {
  let sent = 0;
  const orgs = await ctx.d.c.orgs.find({ 'settings.digest.enabled': true, suspended: { $ne: true } }).toArray();
  for (const org of orgs) {
    const d = org.settings.digest;
    if (!isDigestDue(d, nowMs, org.timezone)) continue;
    // Claim this week's send first, so two workers (or a retry) cannot both send it.
    const due = lastScheduled(DateTime.fromMillis(nowMs, { zone: org.timezone }), d!.day, d!.hour).toJSDate();
    const claimed = await ctx.d.c.orgs.updateOne({ _id: org._id, $or: [{ 'settings.digest.lastSentAt': null }, { 'settings.digest.lastSentAt': { $lt: due } }] }, { $set: { 'settings.digest.lastSentAt': new Date(nowMs) } });
    if (!claimed.modifiedCount) continue;
    try {
      const to = await digestRecipients(ctx, org);
      if (!to.length) continue;
      const { subject, content } = await buildDigest(ctx, org, nowMs);
      await ctx.mail.send(to, subject, content); sent++;
    } catch (e) { ctx.log.error({ err: e, orgId: String(org._id) }, 'weekly digest failed'); }
  }
  return sent;
}

import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { WEBHOOK_EVENTS, type WebhookEventId } from '@churchscreens/shared';
import type { Ctx } from '../context.js';
import type { OrgDoc, WebhookDoc } from '../db.js';
import { decryptSecret } from './secrets.js';
import { assertPublicUrl } from './snapshot.js';

export interface HookData { title?: string; by?: string; screen?: string; note?: string; detail?: string; path?: string; tone?: string; error?: string }
const label = (id: string) => WEBHOOK_EVENTS.find((e) => e.id === id)?.label ?? id;

/** A link into the admin app, for the "Open" button in a message. */
export function adminUrl(ctx: Ctx, org: OrgDoc, path = '/'): string {
  return `${ctx.cfg.PUBLIC_URL}${ctx.cfg.SELF_HOSTED ? '' : `/o/${org.slug}`}${path}`;
}

/** The sentence a person reads in Slack or any chat tool that understands Slack's format. */
export function describe(type: string, d: HookData): { headline: string; lines: string[] } {
  const t = d.title ? `“${d.title}”` : 'A slide';
  switch (type) {
    case 'slide.submitted': return { headline: `${t} is waiting for approval`, lines: [d.by ? `Submitted by ${d.by}` : ''] };
    case 'slide.approved': return { headline: `${t} was approved`, lines: [d.by ? `Approved by ${d.by}` : ''] };
    case 'slide.rejected': return { headline: `${t} was sent back`, lines: [d.by ? `By ${d.by}` : '', d.note ? `“${d.note}”` : ''] };
    case 'slide.published': return { headline: `${t} is live`, lines: [d.by ? `Published by ${d.by}` : ''] };
    case 'screen.offline': return { headline: `${d.screen ?? 'A screen'} is offline`, lines: [d.detail ?? ''] };
    case 'screen.online': return { headline: `${d.screen ?? 'A screen'} is back online`, lines: [] };
    case 'alert.sent': return { headline: `Urgent message: ${d.title ?? ''}`, lines: [d.detail ?? '', d.by ? `Sent by ${d.by}` : '', d.screen ? `On: ${d.screen}` : ''] };
    case 'asset.failed': return { headline: `${d.title ? `“${d.title}”` : 'A file'} could not be processed`, lines: [d.error ?? ''] };
    default: return { headline: label(type), lines: [] };
  }
}

const EMOJI: Record<string, string> = { 'slide.submitted': ':inbox_tray:', 'slide.approved': ':white_check_mark:', 'slide.rejected': ':leftwards_arrow_with_hook:', 'slide.published': ':tv:', 'screen.offline': ':warning:', 'screen.online': ':large_green_circle:', 'alert.sent': ':rotating_light:', 'asset.failed': ':x:' };

/** Slack's incoming-webhook format. Mattermost, Rocket.Chat and Discord (with /slack on the URL) read it too. */
export function slackBody(type: string, orgName: string, d: HookData, link: string | null) {
  const { headline, lines } = describe(type, d); const emoji = EMOJI[type] ?? ':bell:';
  const text = `${emoji} ${headline}`;
  const esc = (x: string) => x.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
  const blocks: any[] = [{ type: 'section', text: { type: 'mrkdwn', text: `${emoji} *${esc(headline)}*` } }];
  const detail = lines.filter(Boolean).map(esc).join('\n');
  if (detail) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: detail } });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: `ChurchScreens · ${esc(orgName)}` }] });
  if (link) blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open' }, url: link }] });
  return { text, blocks };
}

export const jsonBody = (type: string, org: OrgDoc, d: HookData, link: string | null) => ({ event: type, at: new Date().toISOString(), organization: { id: String(org._id), name: org.name }, data: d, url: link, summary: describe(type, d).headline });

/** HMAC the receiver can check to be sure the call came from this server. Header: X-ChurchScreens-Signature: sha256=<hex>. */
export const sign = (secret: string, body: string) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

async function post(ctx: Ctx, hook: WebhookDoc, body: string): Promise<{ ok: boolean; status?: number; error?: string }> {
  const url = decryptSecret(ctx.cfg.SESSION_SECRET, hook.urlEnc);
  if (!url) return { ok: false, error: 'The saved address could not be read. Save it again.' };
  try {
    await assertPublicUrl(url, ctx.cfg.ALLOW_PRIVATE_URLS);
    const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'ChurchScreens-Webhook/1.0' };
    const secret = hook.secretEnc ? decryptSecret(ctx.cfg.SESSION_SECRET, hook.secretEnc) : null;
    if (hook.format === 'json' && secret) headers['x-churchscreens-signature'] = sign(secret, body);
    const res = await fetch(url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(8000) });
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
    return { ok: false, status: res.status, error: res.status >= 300 && res.status < 400 ? 'The address redirects. Use the final address.' : `The other end answered ${res.status}.` };
  } catch (e: any) { return { ok: false, error: String(e?.message ?? e).slice(0, 200) }; }
}

/** Sends one message and remembers how it went. Called by the delivery job; the job retries failures. */
export async function deliver(ctx: Ctx, hookId: string, type: string, d: HookData, opts: { test?: boolean } = {}): Promise<{ ok: boolean; status?: number; error?: string }> {
  const hook = await ctx.d.c.webhooks.findOne({ _id: new ObjectId(hookId) }); if (!hook) return { ok: true };
  if (!hook.enabled && !opts.test) return { ok: true };
  const org = await ctx.d.c.orgs.findOne({ _id: hook.orgId }); if (!org) return { ok: true };
  const link = d.path ? adminUrl(ctx, org, d.path) : null;
  const data = opts.test ? { ...d, title: d.title ?? 'Test message' } : d;
  const body = JSON.stringify(hook.format === 'slack' ? slackBody(type, org.name, data, link) : jsonBody(type, org, data, link));
  const r = await post(ctx, hook, body);
  await ctx.d.c.webhooks.updateOne({ _id: hook._id }, { $set: { lastDelivery: { at: new Date(), ok: r.ok, status: r.status ?? null, error: r.error ?? null } } });
  return r;
}

/** Queues a message to every enabled webhook that listens for this event. Never throws and never makes the caller wait. */
export function emitHook(ctx: Ctx, org: OrgDoc, type: WebhookEventId, data: HookData): void {
  void (async () => {
    const hooks = await ctx.d.c.webhooks.find({ orgId: org._id, enabled: true, events: type }).toArray();
    for (const h of hooks) await ctx.jobs.enqueueWebhook(String(h._id), type, data, 1);
  })().catch(() => {});
}

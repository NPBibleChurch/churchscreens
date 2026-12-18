import crypto from 'node:crypto';
import { assertPublicUrl } from './snapshot.js';

/**
 * A small, provider-neutral client for "ask a model a question about an image and get JSON back".
 * It talks to each provider's HTTP API directly, so there is no SDK to install and any service that speaks one of these
 * dialects works. "compatible" covers OpenRouter, Groq, Mistral, xAI, DeepSeek, Together, Ollama, LM Studio, vLLM and Azure-style gateways.
 */
export type AiKind = 'anthropic' | 'openai' | 'google' | 'compatible';
export const AI_KINDS: AiKind[] = ['anthropic', 'openai', 'google', 'compatible'];

export interface AiSettings { provider: AiKind; model: string; baseUrl?: string | null; apiKey?: string | null }
export interface AiRequest { system: string; prompt: string; image?: { mime: string; base64: string } }

const DEFAULT_BASE: Record<AiKind, string | null> = {
  anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com/v1', google: 'https://generativelanguage.googleapis.com', compatible: null,
};
const TIMEOUT_MS = 45_000;
const MAX_REPLY_CHARS = 20_000;

export class AiError extends Error { constructor(message: string, public status = 502) { super(message); } }

// ---- keys at rest ----
const keyFor = (secret: string) => crypto.createHash('sha256').update(`churchscreens-ai-key:${secret}`).digest();
/** Encrypts a provider API key so a database dump alone does not expose it. The key is derived from SESSION_SECRET. */
export function encryptSecret(secret: string, plain: string): string {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', keyFor(secret), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
export function decryptSecret(secret: string, enc: string): string | null {
  try {
    const [v, iv, tag, ct] = enc.split('.'); if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(secret), Buffer.from(iv, 'base64url')); d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}
export const keyHint = (k: string) => (k.length > 8 ? `…${k.slice(-4)}` : '…');

// ---- request shaping (exported for tests) ----
export function buildRequest(s: AiSettings, r: AiRequest): { url: string; headers: Record<string, string>; body: unknown } {
  const base = (s.baseUrl?.trim() || DEFAULT_BASE[s.provider] || '').replace(/\/+$/, '');
  if (!base) throw new AiError('Add the address of the service (its base URL).', 422);
  const json = { 'content-type': 'application/json' };
  if (s.provider === 'anthropic') {
    const content: unknown[] = [];
    if (r.image) content.push({ type: 'image', source: { type: 'base64', media_type: r.image.mime, data: r.image.base64 } });
    content.push({ type: 'text', text: r.prompt });
    return { url: `${base}/v1/messages`, headers: { ...json, 'x-api-key': s.apiKey ?? '', 'anthropic-version': '2023-06-01' },
      body: { model: s.model, max_tokens: 1024, system: r.system, messages: [{ role: 'user', content }] } };
  }
  if (s.provider === 'google') {
    const parts: unknown[] = [];
    if (r.image) parts.push({ inline_data: { mime_type: r.image.mime, data: r.image.base64 } });
    parts.push({ text: r.prompt });
    return { url: `${base}/v1beta/models/${encodeURIComponent(s.model)}:generateContent`, headers: { ...json, 'x-goog-api-key': s.apiKey ?? '' },
      body: { systemInstruction: { parts: [{ text: r.system }] }, contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json' } } };
  }
  // OpenAI and anything that copies its chat-completions API.
  const content: unknown[] = [{ type: 'text', text: r.prompt }];
  if (r.image) content.push({ type: 'image_url', image_url: { url: `data:${r.image.mime};base64,${r.image.base64}` } });
  return { url: `${base}/chat/completions`, headers: { ...json, ...(s.apiKey ? { authorization: `Bearer ${s.apiKey}` } : {}) },
    body: { model: s.model, messages: [{ role: 'system', content: r.system }, { role: 'user', content }], ...(s.provider === 'openai' ? { response_format: { type: 'json_object' } } : {}) } };
}

export function extractText(provider: AiKind, j: any): string {
  const t = provider === 'anthropic' ? (j?.content ?? []).filter((p: any) => p.type === 'text').map((p: any) => p.text).join('')
    : provider === 'google' ? (j?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('')
    : j?.choices?.[0]?.message?.content;
  if (typeof t !== 'string' || !t.trim()) throw new AiError('The model sent back an empty reply.');
  return t.slice(0, MAX_REPLY_CHARS);
}

/** Models sometimes wrap JSON in prose or a code fence. Take the outermost object. */
export function parseJsonReply(text: string): unknown {
  const a = text.indexOf('{'); const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new AiError('The model did not answer in the expected format.');
  try { return JSON.parse(text.slice(a, b + 1)); } catch { throw new AiError('The model did not answer in the expected format.'); }
}

function explain(status: number, body: any): string {
  const detail = String(body?.error?.message ?? body?.error ?? body?.message ?? '').replace(/\s+/g, ' ').slice(0, 160);
  if (status === 401 || status === 403) return 'The provider rejected the API key. Check it and try again.';
  if (status === 404) return 'The provider did not recognize the model or the address. Check the model name and base URL.';
  if (status === 429) return 'The provider is limiting requests, or the account is out of credit.';
  if (status === 400 && /image|vision|modal/i.test(detail)) return 'This model cannot read images. Choose a vision-capable model.';
  return `The provider returned an error (${status})${detail ? `: ${detail}` : '.'}`;
}

export interface AiRuntime { allowPrivate: boolean; fetchImpl?: typeof fetch }

/** Sends one request and returns the parsed JSON object from the reply. */
export async function askJson(s: AiSettings, r: AiRequest, rt: AiRuntime): Promise<unknown> {
  if (!s.model.trim()) throw new AiError('Choose a model.', 422);
  const req = buildRequest(s, r);
  // A custom address is admin-supplied, so it gets the same private-network guard as web-page slides.
  if (s.baseUrl?.trim()) await assertPublicUrl(req.url, rt.allowPrivate).catch((e) => {
    throw new AiError(/private/i.test(String(e.message)) ? 'That address is on a private network. To use a model on your own network, the server needs ALLOW_PRIVATE_URLS=true.' : String(e.message), 422);
  });
  let res: Response;
  try { res = await (rt.fetchImpl ?? fetch)(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' }); }
  catch (e: any) { throw new AiError(e?.name === 'TimeoutError' ? 'The provider took too long to answer.' : 'Could not reach the provider. Check the address and your network.'); }
  const raw = await res.text().catch(() => '');
  let body: any = null; try { body = JSON.parse(raw); } catch { /* not JSON */ }
  if (!res.ok) throw new AiError(explain(res.status, body), res.status === 401 || res.status === 403 ? 422 : 502);
  return parseJsonReply(extractText(s.provider, body));
}

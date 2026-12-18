import crypto from 'node:crypto';

const keyFor = (secret: string) => crypto.createHash('sha256').update(`churchscreens-ai-key:${secret}`).digest();
/** Encrypts a stored credential so a database dump alone does not expose it. The key is derived from SESSION_SECRET. */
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

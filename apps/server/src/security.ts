import crypto from 'node:crypto';
import argon2 from 'argon2';

export const hashPassword = (pw: string) => argon2.hash(pw, { type: argon2.argon2id });
export const verifyPassword = async (hash: string | null, pw: string) => { if (!hash) return false; try { return await argon2.verify(hash, pw); } catch { return false; } };
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256hex = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
export const hashToken = (t: string) => sha256hex(t);

/** Unambiguous 6-char pairing code, shown as `K7Q-4MX`. */
export function pairingCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
export const formatCode = (c: string) => `${c.slice(0, 3)}-${c.slice(3)}`;
export const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

// --- Signed, time-limited asset URLs ---
export function signAsset(secret: string, sha256: string, exp: number): string {
  return crypto.createHmac('sha256', secret).update(`${sha256}.${exp}`).digest('base64url');
}
export function verifyAssetSig(secret: string, sha256: string, exp: number, sig: string): boolean {
  if (!exp || exp < Math.floor(Date.now() / 1000)) return false;
  const want = signAsset(secret, sha256, exp);
  const a = Buffer.from(want); const b = Buffer.from(sig || '');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ---
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) { const i = B32.indexOf(ch); if (i < 0) continue; value = (value << 5) | i; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
export function totpAt(secret: string, timeMs = Date.now(), step = 30): string {
  const counter = Math.floor(timeMs / 1000 / step);
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0xf;
  const code = ((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3];
  return String(code % 1_000_000).padStart(6, '0');
}
export function verifyTotp(secret: string, code: string, timeMs = Date.now()): boolean {
  const c = (code || '').replace(/\s/g, '');
  return [-1, 0, 1].some((d) => totpAt(secret, timeMs + d * 30_000) === c);
}
export const totpUri = (secret: string, email: string) => `otpauth://totp/ChurchScreens:${encodeURIComponent(email)}?secret=${secret}&issuer=ChurchScreens`;

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 48) || 'org';

import { DateTime } from 'luxon';

/** "Thu, Dec 24 at 8:00 PM" */
export function humanDateTime(iso: string | Date | number, tz = 'UTC'): string {
  const d = iso instanceof Date ? DateTime.fromJSDate(iso, { zone: tz }) : typeof iso === 'number' ? DateTime.fromMillis(iso, { zone: tz }) : DateTime.fromISO(iso, { zone: tz });
  return d.toFormat("ccc, LLL d 'at' h:mm a");
}
/** "2 h ago", "now", "Yesterday" */
export function relativeTime(iso: string | Date | number | null | undefined, nowMs = Date.now()): string {
  if (iso == null) return 'never';
  const t = typeof iso === 'number' ? iso : iso instanceof Date ? iso.getTime() : Date.parse(iso);
  const s = Math.round((nowMs - t) / 1000);
  if (s < 45) return 'now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const days = Math.round(s / 86400);
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}
export const mmss = (sec: number): string => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

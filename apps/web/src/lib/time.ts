import { DateTime } from 'luxon';

/** ISO (UTC) → value for <input type="datetime-local"> in the org's time zone. */
export const toLocalInput = (iso: string | null | undefined, tz: string) => (iso ? DateTime.fromISO(iso).setZone(tz).toFormat("yyyy-LL-dd'T'HH:mm") : '');
/** datetime-local value in the org's time zone → ISO UTC. */
export const fromLocalInput = (v: string, tz: string) => (v ? DateTime.fromFormat(v, "yyyy-LL-dd'T'HH:mm", { zone: tz }).toUTC().toISO()! : null);
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const fmtHour = (h: number) => { const hh = Math.floor(h), m = Math.round((h - hh) * 60); const ap = hh >= 12 && hh < 24 ? 'PM' : 'AM'; const d = ((hh + 11) % 12) + 1; return `${d}${m ? ':' + String(m).padStart(2, '0') : ''} ${ap}`; };
export const hmToHours = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h + m / 60; };
export const fmtHM = (hm: string) => fmtHour(hmToHours(hm));
export const rid = () => Math.random().toString(36).slice(2, 10);

import { DateTime } from 'luxon';
import type { SlideWindowT } from './schemas';

export const hmToMinutes = (hm: string): number => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
};

/** Is `ms` inside the slide window, evaluated in `tz`? */
export function isInWindow(window: SlideWindowT | null | undefined, ms: number, tz: string): boolean {
  if (!window) return true;
  if (window.startsAt && ms < Date.parse(window.startsAt)) return false;
  if (window.endsAt && ms >= Date.parse(window.endsAt)) return false;
  const needsLocal = (window.daysOfWeek && window.daysOfWeek.length) || (window.timeOfDay && window.timeOfDay.length);
  if (!needsLocal) return true;
  const local = DateTime.fromMillis(ms, { zone: tz });
  const dow = local.weekday % 7;
  const mins = local.hour * 60 + local.minute;
  const days = window.daysOfWeek && window.daysOfWeek.length ? window.daysOfWeek : null;
  const ranges = window.timeOfDay && window.timeOfDay.length ? window.timeOfDay : null;
  if (!ranges) return !days || days.includes(dow);
  // Ranges belong to the day they start on; overnight ranges spill into the next day.
  for (const r of ranges) {
    const s = hmToMinutes(r.start);
    const e = hmToMinutes(r.end);
    if (s < e) {
      if ((!days || days.includes(dow)) && mins >= s && mins < e) return true;
    } else if (s > e) {
      if ((!days || days.includes(dow)) && mins >= s) return true;
      const prev = (dow + 6) % 7;
      if ((!days || days.includes(prev)) && mins < e) return true;
    }
  }
  return false;
}

/** Instants (ms) inside [fromMs, toMs) where `isInWindow` may change. */
export function windowBoundaries(window: SlideWindowT | null | undefined, fromMs: number, toMs: number, tz: string): number[] {
  const out: number[] = [];
  if (!window) return out;
  if (window.startsAt) out.push(Date.parse(window.startsAt));
  if (window.endsAt) out.push(Date.parse(window.endsAt));
  const hasDays = window.daysOfWeek && window.daysOfWeek.length;
  const hasTimes = window.timeOfDay && window.timeOfDay.length;
  if (hasDays || hasTimes) {
    let day = DateTime.fromMillis(fromMs, { zone: tz }).startOf('day').minus({ days: 1 });
    const end = DateTime.fromMillis(toMs, { zone: tz }).plus({ days: 1 });
    while (day < end) {
      out.push(day.toMillis());
      for (const r of window.timeOfDay ?? []) {
        const s = hmToMinutes(r.start);
        const e = hmToMinutes(r.end);
        out.push(day.plus({ minutes: s }).toMillis());
        out.push(day.plus({ minutes: e }).toMillis());
      }
      day = day.plus({ days: 1 }).startOf('day');
    }
  }
  return out.filter((t) => t > fromMs && t < toMs);
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function describeDays(days?: number[] | null): string {
  if (!days || days.length === 0 || days.length === 7) return 'Every day';
  const s = [...days].sort((a, b) => a - b);
  const key = s.join(',');
  if (key === '0') return 'Sundays';
  if (key === '6') return 'Saturdays';
  if (key === '1,2,3,4,5') return 'Weekdays';
  if (key === '0,6') return 'Weekends';
  // contiguous run
  const contiguous = s.every((d, i) => i === 0 || d === s[i - 1] + 1);
  if (contiguous && s.length > 2) return `${DOW[s[0]]}–${DOW[s[s.length - 1]]}`;
  return s.map((d) => DOW[d]).join(', ');
}

/** "Dec 1 – Dec 24 · Every day" (the same wording the Slides grid uses). */
export function formatWindow(window: SlideWindowT | null | undefined, tz = 'UTC'): string {
  if (!window || (!window.startsAt && !window.endsAt && !window.daysOfWeek?.length && !window.timeOfDay?.length)) return 'Always';
  const f = (iso: string) => DateTime.fromISO(iso, { zone: tz }).toFormat('LLL d');
  let range: string;
  if (window.startsAt && window.endsAt) range = `${f(window.startsAt)} – ${f(window.endsAt)}`;
  else if (window.startsAt) range = `From ${f(window.startsAt)}`;
  else if (window.endsAt) range = `Until ${f(window.endsAt)}`;
  else range = 'Ongoing';
  const days = describeDays(window.daysOfWeek);
  const times = window.timeOfDay?.length ? ` · ${window.timeOfDay.map((r) => `${r.start}–${r.end}`).join(', ')}` : '';
  return `${range} · ${days}${times}`;
}

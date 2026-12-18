import { z } from 'zod';

/** One occurrence of a calendar event, in the shape ChurchScreens uses everywhere. */
export interface CalEvent {
  /** Event instance id. */
  id: string; eventId: string; name: string; summary: string;
  startsAt: string; endsAt: string | null; allDay: boolean;
  location: string; imageUrl: string | null; url: string | null; recurrence: string | null;
}

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const list = z.array(z.string().trim().min(1).max(60)).max(40);

/** Everything about how an auto-generated "this week at church" slide looks and what it shows. */
export const BoardConfigSchema = z.object({
  title: z.string().trim().max(80).default('This week at church'),
  kicker: z.string().trim().max(60).default(''),
  /** Under the title: show the dates the slide covers, for example "Dec 21 to Dec 27". */
  showDates: z.boolean().default(false),
  range: z.object({
    /** rolling: from now for N days. week: the calendar week that contains today. */
    mode: z.enum(['rolling', 'week']).default('rolling'),
    days: z.number().int().min(1).max(60).default(7),
    weekStart: z.number().int().min(0).max(6).default(0),
  }).default({ mode: 'rolling', days: 7, weekStart: 0 }),
  maxEvents: z.number().int().min(2).max(10).default(6),
  layout: z.enum(['list', 'by-day', 'cards']).default('list'),
  /** Show a repeating event once, with its next time, instead of once per occurrence. */
  collapseRepeats: z.boolean().default(true),
  show: z.object({
    time: z.boolean().default(true), endTime: z.boolean().default(false), location: z.boolean().default(true),
    summary: z.boolean().default(false), dateBadge: z.boolean().default(true), moreCount: z.boolean().default(true),
  }).default({ time: true, endTime: false, location: true, summary: false, dateBadge: true, moreCount: true }),
  timeFormat: z.enum(['12h', '24h']).default('12h'),
  style: z.object({
    bg: hex.default('#123b30'), bg2: hex.nullable().default(null), text: hex.default('#ffffff'), accent: hex.default('#f2a93b'),
    font: z.enum(['sans', 'serif']).default('sans'), size: z.enum(['small', 'medium', 'large']).default('medium'),
    align: z.enum(['left', 'center']).default('left'),
    /** An image from the media library behind the list. */
    bgAssetId: z.string().regex(/^[a-f0-9]{24}$/).nullable().default(null), overlay: z.number().int().min(0).max(90).default(55),
    cardOpacity: z.number().int().min(0).max(40).default(10),
  }).default({ bg: '#123b30', bg2: null, text: '#ffffff', accent: '#f2a93b', font: 'sans', size: 'medium', align: 'left', bgAssetId: null, overlay: 55, cardOpacity: 10 }),
  filters: z.object({
    /** Show only events with one of these Planning Center tags. Empty means all. */
    includeTagIds: list.default([]), excludeTagIds: list.default([]),
    /** Hide events whose name contains any of these words. */
    excludeWords: list.default([]),
  }).default({ includeTagIds: [], excludeTagIds: [], excludeWords: [] }),
  empty: z.object({
    /** message: show the message below. pause: stop playing the slide until an event appears. */
    mode: z.enum(['message', 'pause']).default('message'),
    message: z.string().trim().max(120).default('Nothing on the calendar this week. Enjoy the rest!'),
  }).default({ mode: 'message', message: 'Nothing on the calendar this week. Enjoy the rest!' }),
  /** How often the server checks Planning Center. The slide only changes when something did. */
  refreshMinutes: z.number().int().min(15).max(1440).default(60),
});
export type BoardConfig = z.infer<typeof BoardConfigSchema>;
export const defaultBoardConfig = (): BoardConfig => BoardConfigSchema.parse({});

export const PcoOptionsSchema = z.object({
  /** Events from the calendar that you can pick from, and the "From calendar" slide start. */
  leadDays: z.number().int().min(0).max(120).default(14),
  endMode: z.enum(['end', 'end-of-day']).default('end-of-day'),
  /** church-center: only events published to Church Center. all: every approved event. */
  visibility: z.enum(['church-center', 'all']).default('church-center'),
  includeTagIds: list.default([]), excludeTagIds: list.default([]),
  excludeWords: list.default([]),
  /** Lets people make and keep updating "This week at church" slides. The calendar picker works either way. */
  boardEnabled: z.boolean().default(true),
});
export type PcoOptions = z.infer<typeof PcoOptionsSchema>;
export const defaultPcoOptions = (): PcoOptions => PcoOptionsSchema.parse({});

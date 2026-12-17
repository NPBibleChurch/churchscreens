import { z } from 'zod';

export const ObjectIdStr = z.string().min(1);
export const IsoDate = z.string().datetime({ offset: true });
export const HHmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Use HH:mm');

export const ThemePref = z.enum(['system', 'light', 'dark']);
export const Role = z.enum(['owner', 'admin', 'editor', 'viewer']);
export const AssetType = z.enum(['image', 'video', 'stream', 'url']);
export const SlideStatus = z.enum(['draft', 'pending', 'published', 'archived']);
export const Fit = z.enum(['cover', 'contain']);
export const AssetStatus = z.enum(['processing', 'ready', 'failed']);
export const RenditionKind = z.enum(['original', 'playback', 'poster', 'snapshot']);

export const TimeRange = z.object({ start: HHmm, end: HHmm });
export const SlideWindow = z.object({
  startsAt: IsoDate.optional().nullable(),
  endsAt: IsoDate.optional().nullable(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional().nullable(),
  timeOfDay: z.array(TimeRange).optional().nullable(),
});

export const SlideInput = z.object({
  assetId: ObjectIdStr,
  title: z.string().trim().min(1).max(120),
  kicker: z.string().trim().max(160).optional().nullable(),
  durationSec: z.number().int().min(1).max(3600).optional().nullable(),
  fit: Fit.default('cover'),
  window: SlideWindow.default({}),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
});
export const SlidePatch = SlideInput.partial();

export const PlaylistItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('slide'), slideId: ObjectIdStr }),
  z.object({ kind: z.literal('tag'), tag: z.string().trim().min(1).max(40) }),
]);
export const PlaylistInput = z.object({
  name: z.string().trim().min(1).max(80),
  items: z.array(PlaylistItem).default([]),
  order: z.enum(['manual', 'shuffle']).default('manual'),
  isOrgDefault: z.boolean().optional(),
});

export const WeeklyBlock = z.object({
  id: z.string().min(1),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  start: HHmm,
  end: HHmm,
  playlistId: ObjectIdStr,
  streamAssetId: ObjectIdStr.optional().nullable(),
});
export const OneTimeBlock = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80).optional(),
  startsAt: IsoDate,
  endsAt: IsoDate,
  playlistId: ObjectIdStr,
  streamAssetId: ObjectIdStr.optional().nullable(),
});
export const ScheduleInput = z.object({
  targetType: z.enum(['screen', 'group']),
  targetId: ObjectIdStr,
  kind: z.enum(['weekly', 'oneTime']),
  name: z.string().trim().max(80).optional(),
  weeklyBlocks: z.array(WeeklyBlock).default([]),
  oneTimeBlocks: z.array(OneTimeBlock).default([]),
  priority: z.number().int().min(0).max(100).default(0),
});

export const ScreenInput = z.object({
  name: z.string().trim().min(1).max(80),
  locationId: ObjectIdStr.optional().nullable(),
  groupIds: z.array(ObjectIdStr).default([]),
  resolution: z.object({ width: z.number().int().min(320).max(7680), height: z.number().int().min(240).max(4320) }).default({ width: 1920, height: 1080 }),
  frameRate: z.union([z.literal(30), z.literal(60)]).default(30),
  audioEnabled: z.boolean().default(false),
  defaultPlaylistId: ObjectIdStr.optional().nullable(),
});

export const SetupInput = z.object({
  orgName: z.string().trim().min(2).max(120),
  name: z.string().trim().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(10).max(200),
  timezone: z.string().default('America/Chicago'),
});
export const LoginInput = z.object({ email: z.string().email(), password: z.string().min(1), totp: z.string().optional() });

export type SlideWindowT = z.infer<typeof SlideWindow>;
export type SlideInputT = z.infer<typeof SlideInput>;
export type PlaylistItemT = z.infer<typeof PlaylistItem>;
export type WeeklyBlockT = z.infer<typeof WeeklyBlock>;
export type OneTimeBlockT = z.infer<typeof OneTimeBlock>;
export type RoleT = z.infer<typeof Role>;
export type AssetTypeT = z.infer<typeof AssetType>;
export type SlideStatusT = z.infer<typeof SlideStatus>;

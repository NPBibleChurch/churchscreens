import type { SlideWindowT, PlaylistItemT, WeeklyBlockT, OneTimeBlockT, RoleT, AssetTypeT, SlideStatusT } from './schemas';

/** Compiler-facing, JSON-friendly shapes. */
export interface CompilerSlide {
  id: string;
  title: string;
  status: SlideStatusT;
  tags: string[];
  window?: SlideWindowT | null;
  durationSec: number;
  fit: 'cover' | 'contain';
  kind: AssetTypeT;
  /** `sha256:…` of the playback copy (or latest snapshot). Null for streams. */
  rendition: string | null;
  streamUrl?: string | null;
  assetId: string;
}
export interface CompilerPlaylist { id: string; name: string; items: PlaylistItemT[]; order: 'manual' | 'shuffle' }
export interface CompilerSchedule {
  id: string;
  targetType: 'screen' | 'group';
  targetId: string;
  kind: 'weekly' | 'oneTime';
  weeklyBlocks: WeeklyBlockT[];
  oneTimeBlocks: OneTimeBlockT[];
  priority: number;
  name?: string;
}
export interface CompilerStream { id: string; url: string }

export type SourceLevel = 'screenOneTime' | 'groupOneTime' | 'screenWeekly' | 'groupWeekly' | 'screenDefault' | 'orgDefault' | 'none';

export interface TimelineEntry {
  slideId: string;
  title: string;
  kind: AssetTypeT;
  rendition: string | null;
  durationSec: number;
  fit: 'cover' | 'contain';
  streamUrl?: string | null;
}
export interface TimelineSegment {
  from: string;
  to: string;
  level: SourceLevel;
  scheduleId?: string;
  blockId?: string;
  blockName?: string;
  playlistId: string | null;
  playlistName?: string;
  /** If set, the client plays this HLS stream when it is live and falls back to `sequence` silently. */
  streamTakeover?: { assetId: string; url: string } | null;
  sequence: TimelineEntry[];
  loopSec: number;
}
export interface CompiledTimeline {
  generatedAt: string;
  from: string;
  to: string;
  timezone: string;
  segments: TimelineSegment[];
}
export interface CompileInput {
  from: Date;
  horizonDays?: number;
  timezone: string;
  screenId: string;
  groupIds: string[];
  screenDefaultPlaylistId?: string | null;
  orgDefaultPlaylistId?: string | null;
  schedules?: CompilerSchedule[];
  playlists: CompilerPlaylist[];
  slides: CompilerSlide[];
  streams?: CompilerStream[];
}

export type { RoleT };
export const ROLE_RANK: Record<RoleT, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

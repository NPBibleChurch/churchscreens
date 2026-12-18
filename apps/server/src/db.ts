import { MongoClient, ObjectId, type Collection, type Db, type Document } from 'mongodb';
import type { Config } from './config.js';
import type { PcoOptions } from '@churchscreens/shared';

export type Id = ObjectId;
export const oid = (v: string | ObjectId): ObjectId => (typeof v === 'string' ? new ObjectId(v) : v);
export const isOid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);

export interface OrgDoc { _id: Id; name: string; slug: string; timezone: string; settings: OrgSettings; quotas?: { storageBytes?: number; screens?: number }; suspended?: boolean; createdAt: Date }
export interface OrgSettings { defaultSlideDurationSec: number; archiveAfterDays: number; defaultPlaylistId?: string | null; maxUploadMb: number; branding?: { color?: string };
  /** AI assist provider. The API key is stored encrypted and is never sent to the browser. */
  ai?: { provider: 'anthropic' | 'openai' | 'google' | 'compatible'; model: string; baseUrl?: string | null; keyEnc?: string | null; keyHint?: string | null } | null;
  /** Weekly email to owners and admins. `day` is 0 (Sunday) to 6, `hour` is 0 to 23 in the church's time zone. */
  digest?: { enabled: boolean; day: number; hour: number; lastSentAt?: Date | null };
  /** Planning Center Calendar. `credEnc` is an encrypted JSON blob (a personal token or OAuth tokens) that is never sent to the browser. */
  pco?: { kind: 'token' | 'oauth'; credEnc: string; hint: string; account?: string | null; connectedAt: Date; options?: Partial<PcoOptions> } | null;
  /** A public link people without an account can use to send in a slide. Submissions wait for approval like any other slide. */
  /** Sign in with a Google Workspace account. Only accounts of `domain` may sign in. `secretEnc` is encrypted and never sent to the browser. */
  google?: { enabled: boolean; domain: string; defaultRole: 'viewer' | 'editor' | 'admin'; autoJoin: boolean; required?: boolean; clientId?: string | null; secretEnc?: string | null; secretHint?: string | null } | null;
  submissions?: { enabled: boolean; token: string; instructions?: string | null; requireEmail?: boolean } | null }
export interface LocationDoc { _id: Id; orgId: Id; name: string; timezone?: string | null; createdAt: Date }
export interface UserDoc { _id: Id; email: string; name: string; passwordHash: string | null; mfa: { enabled: boolean; secret?: string | null; pendingSecret?: string | null }; preferences: { theme: 'system' | 'light' | 'dark' }; createdAt: Date; lastLoginAt?: Date }
export interface MembershipDoc { _id: Id; userId: Id; orgId: Id; role: 'owner' | 'admin' | 'editor' | 'viewer'; locationIds?: string[]; createdAt: Date }
export interface InvitationDoc { _id: Id; orgId: Id; email: string; role: MembershipDoc['role']; locationIds?: string[]; tokenHash: string; invitedBy: Id; expiresAt: Date; createdAt: Date; acceptedAt?: Date }
export interface ApiTokenDoc { _id: Id; orgId: Id; userId: Id; name: string; tokenHash: string; prefix: string; role: MembershipDoc['role']; createdAt: Date; lastUsedAt?: Date }
export interface LoginTokenDoc { _id: Id; userId: Id; tokenHash: string; expiresAt: Date; kind: 'magic' }

export interface AssetDoc {
  _id: Id; orgId: Id; type: 'image' | 'video' | 'stream' | 'url'; name: string;
  source: { blobKey?: string; sha256?: string; url?: string; filename?: string; mime?: string; bytes?: number };
  meta: { width?: number; height?: number; durationSec?: number; codec?: string; fps?: number; hasAudio?: boolean; hasAlpha?: boolean };
  status: 'processing' | 'ready' | 'failed'; progress?: number; error?: string | null; tags: string[];
  /** Processing bookkeeping: how many times a worker has started on this asset, and when it last reported in. */
  attempts?: number; heartbeatAt?: Date | null;
  refreshEverySec?: number; stream?: { live: boolean | null; checkedAt?: Date };
  /** Settings of the in-app slide designer, kept so a designed slide can be reopened and edited. */
  design?: Record<string, unknown>;
  createdBy: Id; createdAt: Date; updatedAt: Date;
}
export interface RenditionDoc {
  _id: Id; orgId: Id; assetId: Id; kind: 'original' | 'playback' | 'poster' | 'snapshot'; variant?: 'uhd' | 'hd';
  blobKey: string; sha256: string; bytes: number; mime: string; width?: number; height?: number; status: 'ready' | 'failed';
  capturedAt?: Date; refreshEverySec?: number; createdAt: Date;
}
export interface SlideFields { assetId: string; title: string; kicker?: string | null; durationSec?: number | null; fit: 'cover' | 'contain'; window: Record<string, unknown>; tags: string[] }
export interface SlideDoc extends SlideFields {
  _id: Id; orgId: Id; status: 'draft' | 'pending' | 'published' | 'archived';
  pendingRevision?: (Partial<SlideFields> & { submittedAt?: Date | null; submittedBy: string }) | null;
  submittedBy?: string | null; submittedAt?: Date | null; reviewedBy?: string | null; reviewedAt?: Date | null; reviewNote?: string | null;
  createdBy: string; createdAt: Date; updatedAt: Date; publishedAt?: Date | null; archivedAt?: Date | null;
  /** Set while a published slide is paused: it stays approved and in its playlists but does not play. */
  pausedAt?: Date | null; pausedBy?: string | null;
  /** Set when the slide came in through the public submission link. */
  submitter?: { name: string; email?: string | null; notes?: string | null } | null;
}
export interface PlaylistDoc { _id: Id; orgId: Id; name: string; items: ({ kind: 'slide'; slideId: string } | { kind: 'tag'; tag: string })[]; order: 'manual' | 'shuffle'; createdAt: Date; updatedAt: Date }
export interface ScreenGroupDoc { _id: Id; orgId: Id; name: string; locationId?: string | null; createdAt: Date }
export interface ScreenDoc {
  _id: Id; orgId: Id; name: string; locationId?: string | null; groupIds: string[]; resolution: { width: number; height: number }; frameRate: 30 | 60; audioEnabled: boolean;
  defaultPlaylistId?: string | null; deviceId?: string | null; lastSeen?: Date | null; status: 'unpaired' | 'online' | 'offline'; clientLabel?: string | null;
  nowPlaying?: { slideId?: string; title?: string; playlist?: string | null } | null; health?: Record<string, unknown> | null; outageAlertedAt?: Date | null; createdAt: Date;
}
export interface ScheduleDoc { _id: Id; orgId: Id; targetType: 'screen' | 'group'; targetId: string; kind: 'weekly' | 'oneTime'; name?: string; weeklyBlocks: any[]; oneTimeBlocks: any[]; priority: number; createdAt: Date; updatedAt: Date }
export interface DeviceDoc { _id: Id; orgId: Id; screenId: string; platform: string; model: string; agentVersion?: string; capabilities: string[]; tokenHash: string; pairedAt: Date; lastHeartbeat?: Record<string, unknown> | null; lastHeartbeatAt?: Date | null; cache?: { usedBytes?: number; freeBytes?: number } | null; revokedAt?: Date | null }
export interface PairingCodeDoc { _id: Id; code: string; deviceNonce: string; platform: string; model: string; agentVersion?: string; capabilities: string[]; ip: string; expiresAt: Date; claimed?: { token: string; screenId: string; deviceId: string; orgId: string } | null; createdAt: Date }
export interface AuditDoc { _id: Id; orgId: Id; actor: { userId?: string; name?: string; kind: 'user' | 'system' | 'token' | 'device' }; action: string; entity: { type: string; id?: string; name?: string }; diff?: unknown; at: Date }
export interface CompiledDoc { _id: Id; orgId: Id; screenId: string; etag: string; timeline: any; assets: { sha256: string; bytes: number; mime: string; kind: string; width?: number; height?: number; variant?: string }[]; compiledAt: Date }
export interface CommandDoc { _id: Id; orgId: Id; screenId: string; command: 'reload' | 'reboot' | 'identify'; createdAt: Date; deliveredAt?: Date | null; ackedAt?: Date | null }
export interface DeviceLogDoc { _id: Id; orgId: Id; screenId: string; deviceId: string; at: Date; level: string; message: string }

/** A slide whose picture is generated from the calendar. The slide itself is an ordinary slide. */
export interface BoardDoc { _id: Id; orgId: Id; slideId: string; config: Record<string, unknown>; createdBy: string; createdAt: Date; updatedAt: Date;
  lastHash?: string | null; lastRenderedAt?: Date | null; lastCheckedAt?: Date | null; eventCount?: number | null; error?: string | null;
  /** A freshly rendered asset that is still processing. It replaces the slide's picture once it is ready. */
  pendingAssetId?: string | null; pendingHash?: string | null; pendingSince?: Date | null; pausedByBoard?: boolean }

/** An outgoing webhook. The URL is stored encrypted: for Slack it is a secret. */
export interface WebhookDoc { _id: Id; orgId: Id; name: string; format: 'slack' | 'json'; urlEnc: string; urlHint: string; secretEnc?: string | null; events: string[]; enabled: boolean;
  lastDelivery?: { at: Date; ok: boolean; status?: number | null; error?: string | null } | null; createdBy: string; createdAt: Date }
/** An urgent message that takes over screens until it expires or is cleared. */
export interface AlertDoc { _id: Id; orgId: Id; title: string; detail: string; tone: 'urgent' | 'notice' | 'info'; screenIds: string[] | null; assetId: string | null;
  startedAt: Date; expiresAt: Date; clearedAt?: Date | null; createdBy: string; createdByName: string }

export interface Collections {
  orgs: Collection<OrgDoc>; locations: Collection<LocationDoc>; users: Collection<UserDoc>; memberships: Collection<MembershipDoc>; invitations: Collection<InvitationDoc>;
  apiTokens: Collection<ApiTokenDoc>; loginTokens: Collection<LoginTokenDoc>; assets: Collection<AssetDoc>; renditions: Collection<RenditionDoc>; slides: Collection<SlideDoc>;
  playlists: Collection<PlaylistDoc>; screenGroups: Collection<ScreenGroupDoc>; screens: Collection<ScreenDoc>; schedules: Collection<ScheduleDoc>; devices: Collection<DeviceDoc>;
  pairingCodes: Collection<PairingCodeDoc>; auditLog: Collection<AuditDoc>; compiled: Collection<CompiledDoc>; commands: Collection<CommandDoc>; deviceLogs: Collection<DeviceLogDoc>;
  events: Collection<Document>; boards: Collection<BoardDoc>; webhooks: Collection<WebhookDoc>; alerts: Collection<AlertDoc>;
}

export interface Database { client: MongoClient; db: Db; c: Collections }

export async function connectDb(cfg: Config): Promise<Database> {
  const client = new MongoClient(cfg.MONGO_URL, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const db = client.db();
  const col = <T extends Document>(n: string) => db.collection<T>(n);
  const c: Collections = {
    orgs: col('orgs'), locations: col('locations'), users: col('users'), memberships: col('memberships'), invitations: col('invitations'), apiTokens: col('apiTokens'), loginTokens: col('loginTokens'),
    assets: col('assets'), renditions: col('renditions'), slides: col('slides'), playlists: col('playlists'), screenGroups: col('screenGroups'), screens: col('screens'), schedules: col('schedules'),
    devices: col('devices'), pairingCodes: col('pairingCodes'), auditLog: col('auditLog'), compiled: col('compiled'), commands: col('commands'), deviceLogs: col('deviceLogs'), events: col('events'), boards: col('boards'), webhooks: col('webhooks'), alerts: col('alerts'),
  };
  await ensureIndexes(db, c);
  return { client, db, c };
}

async function ensureIndexes(db: Db, c: Collections) {
  await Promise.all([
    c.orgs.createIndex({ slug: 1 }, { unique: true }),
    c.users.createIndex({ email: 1 }, { unique: true }),
    c.memberships.createIndex({ userId: 1, orgId: 1 }, { unique: true }),
    c.memberships.createIndex({ orgId: 1 }),
    c.invitations.createIndex({ tokenHash: 1 }),
    c.invitations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 }),
    c.apiTokens.createIndex({ tokenHash: 1 }, { unique: true }),
    c.loginTokens.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.loginTokens.createIndex({ tokenHash: 1 }),
    c.assets.createIndex({ orgId: 1, type: 1, createdAt: -1 }),
    c.renditions.createIndex({ orgId: 1, assetId: 1 }),
    c.renditions.createIndex({ orgId: 1, sha256: 1 }),
    c.slides.createIndex({ orgId: 1, status: 1 }),
    c.boards.createIndex({ slideId: 1 }, { unique: true }),
    c.boards.createIndex({ orgId: 1 }),
    c.webhooks.createIndex({ orgId: 1 }),
    c.alerts.createIndex({ orgId: 1, expiresAt: -1 }),
    c.orgs.createIndex({ 'settings.submissions.token': 1 }, { unique: true, partialFilterExpression: { 'settings.submissions.token': { $type: 'string' } } }),
    c.playlists.createIndex({ orgId: 1 }),
    c.screens.createIndex({ orgId: 1 }),
    c.screenGroups.createIndex({ orgId: 1 }),
    c.schedules.createIndex({ orgId: 1, targetType: 1, targetId: 1 }),
    c.devices.createIndex({ tokenHash: 1 }, { unique: true }),
    c.pairingCodes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.pairingCodes.createIndex({ code: 1 }),
    c.pairingCodes.createIndex({ deviceNonce: 1 }),
    c.auditLog.createIndex({ orgId: 1, at: -1 }),
    c.compiled.createIndex({ screenId: 1 }, { unique: true }),
    c.commands.createIndex({ screenId: 1, ackedAt: 1 }),
    c.deviceLogs.createIndex({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 14 }),
    c.deviceLogs.createIndex({ screenId: 1, at: -1 }),
  ]);
  const names = (await db.listCollections({ name: 'events' }).toArray());
  if (names.length === 0) {
    await db.createCollection('events', { capped: true, size: 8 * 1024 * 1024, max: 5000 });
    await db.collection('events').insertOne({ type: 'init', at: new Date() });
  }
}

/** Mongo documents → API JSON (`_id` → `id`, ObjectId → string, Date → ISO). */
export function ser<T = any>(doc: any): T {
  if (doc == null) return doc;
  if (doc instanceof ObjectId) return doc.toString() as any;
  if (doc instanceof Date) return doc.toISOString() as any;
  if (Array.isArray(doc)) return doc.map(ser) as any;
  if (typeof doc === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(doc)) {
      if (k === '_id') out.id = ser(v);
      else if (k === 'passwordHash' || k === 'tokenHash' || k === 'mfa' || k === 'urlEnc' || k === 'secretEnc') continue;
      else out[k] = ser(v);
    }
    return out;
  }
  return doc;
}

import { z } from 'zod';
import path from 'node:path';

const bool = (d: boolean) => z.enum(['true', 'false', '1', '0']).default(d ? 'true' : 'false').transform((v) => v === 'true' || v === '1');

const Env = z.object({
  ROLE: z.enum(['web', 'worker']).default('web'),
  RUN_WORKER: bool(false),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(1),
  SELF_HOSTED: bool(true),
  ALLOW_SIGNUP: bool(true),
  INSTANCE_ADMIN_EMAILS: z.string().default(''),
  MONGO_URL: z.string().default('mongodb://127.0.0.1:27017/churchscreens'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_PATH: z.string().default('./data/blobs'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: bool(true),
  IMAGE_MAX_EDGE: z.coerce.number().int().min(640).max(7680).default(3840),
  IMAGE_JPEG_QUALITY: z.coerce.number().int().min(50).max(95).default(82),
  PUBLIC_URL: z.string().default('http://localhost:8080'),
  /** Planning Center OAuth app. When both are set, admins connect with a button; otherwise they paste a personal access token. */
  PCO_CLIENT_ID: z.string().optional(),
  PCO_CLIENT_SECRET: z.string().optional(),
  /** Google sign-in for Workspace. Optional here: an admin can instead paste their own client in Settings. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** Only for tests and proxies. */
  GOOGLE_AUTH_URL: z.string().default('https://accounts.google.com/o/oauth2/v2/auth'),
  GOOGLE_TOKEN_URL: z.string().default('https://oauth2.googleapis.com/token'),
  /** Only for tests and proxies. */
  PCO_API_URL: z.string().default('https://api.planningcenteronline.com'),
  PORT: z.coerce.number().default(8080),
  HOST: z.string().default('0.0.0.0'),
  SESSION_SECRET: z.string().default('dev-only-change-me-dev-only-change-me'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('ChurchScreens <no-reply@localhost>'),
  WEB_DIST: z.string().optional(),
  TMP_PATH: z.string().default('./data/tmp'),
  /** Memory the process may use, in MB. Detected from the container when unset. Video conversion picks lighter ffmpeg settings on small instances. */
  PROCESSING_MEMORY_MB: z.coerce.number().int().min(128).optional(),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  NODE_ENV: z.string().default('development'),
  LOG_LEVEL: z.string().default('info'),
  /** Allow capture of private-network URLs (never in production). */
  ALLOW_PRIVATE_URLS: bool(false),
});

export type Config = z.infer<typeof Env> & { instanceAdmins: string[]; storagePathAbs: string; tmpPathAbs: string };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    console.error('Invalid configuration:\n' + parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
    process.exit(1);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production' && c.SESSION_SECRET.startsWith('dev-only')) {
    console.error('SESSION_SECRET must be set in production.');
    process.exit(1);
  }
  return {
    ...c,
    PUBLIC_URL: c.PUBLIC_URL.replace(/\/$/, ''),
    instanceAdmins: c.INSTANCE_ADMIN_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    storagePathAbs: path.resolve(c.STORAGE_PATH),
    tmpPathAbs: path.resolve(c.TMP_PATH),
  };
}

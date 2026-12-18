import fs from 'node:fs';
import os from 'node:os';

/**
 * How much memory ffmpeg may use. Measured on a 512 MB container (see docs/content/reference/media-processing.md):
 * with ffmpeg's defaults on a many-core host, even a 1080p conversion is killed, because x264 and the decoder allocate
 * frame buffers per thread. Limiting threads and look-ahead brings a 4K to 1080p conversion down to roughly 200-300 MB.
 */
export type ProfileName = 'roomy' | 'lean' | 'minimal';
export interface VideoProfile {
  name: ProfileName;
  /** Threads for the decoder (input option) and the encoder. */
  decodeThreads: number | null; encodeThreads: number | null;
  preset: string; x264: string | null;
  /** Tallest picture we will re-encode. Files that are already compliant are copied, so this does not cap those. */
  maxHeight: number;
}

const GB = 1024 ** 3;
const readNum = (p: string) => { try { const v = fs.readFileSync(p, 'utf8').trim(); return v === 'max' ? null : Number(v); } catch { return null; } };

/** The memory limit this process runs under, in MB: an override, else the container's cgroup limit, else the machine's RAM. */
export function memoryLimitMb(override?: number | null, readers: { cgroup?: () => number | null; total?: () => number } = {}): number {
  if (override && override > 0) return override;
  const cg = (readers.cgroup ?? (() => readNum('/sys/fs/cgroup/memory.max') ?? readNum('/sys/fs/cgroup/memory/memory.limit_in_bytes')))();
  // cgroup v1 reports a huge number when no limit is set.
  if (cg && cg > 0 && cg < 1024 * GB) return Math.floor(cg / 1024 / 1024);
  return Math.floor((readers.total ?? os.totalmem)() / 1024 / 1024);
}

/**
 * Picks ffmpeg settings. `attempt` is 1 for the first try. A try that was killed (almost always out of memory) is repeated with
 * the smallest settings and never re-encodes above 1080p.
 */
export function videoProfile(limitMb: number, attempt = 1): VideoProfile {
  if (attempt >= 3 || limitMb < 768) {
    return { name: 'minimal', decodeThreads: 1, encodeThreads: 1, preset: 'veryfast', x264: 'rc-lookahead=0:ref=1:bframes=0:sync-lookahead=0', maxHeight: 1080 };
  }
  if (attempt === 2 || limitMb < 3072) {
    return { name: 'lean', decodeThreads: 1, encodeThreads: 2, preset: 'veryfast', x264: 'rc-lookahead=5:ref=2:bframes=2:sync-lookahead=0', maxHeight: attempt === 2 || limitMb < 1536 ? 1080 : 2160 };
  }
  return { name: 'roomy', decodeThreads: null, encodeThreads: null, preset: 'medium', x264: null, maxHeight: 2160 };
}

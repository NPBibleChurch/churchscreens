export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public issues?: { path?: string; message: string }[]) { super(message); }
}

let orgPrefix = '';
export function setOrgPrefix(p: string) { orgPrefix = p; }
export function orgBase() { return `/api/v1${orgPrefix}`; }

async function req<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { (init.headers as any)['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  const res = await fetch(url, init);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: any = undefined;
  try { data = text ? JSON.parse(text) : undefined; } catch { /* not json */ }
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.message ?? res.statusText, e.code, e.issues);
  }
  return data as T;
}

/** Instance-level routes: /api/v1/... */
export const api = {
  get: <T = any>(p: string) => req<T>('GET', `/api/v1${p}`),
  post: <T = any>(p: string, b?: unknown) => req<T>('POST', `/api/v1${p}`, b ?? {}),
  patch: <T = any>(p: string, b?: unknown) => req<T>('PATCH', `/api/v1${p}`, b ?? {}),
  put: <T = any>(p: string, b?: unknown) => req<T>('PUT', `/api/v1${p}`, b ?? {}),
  del: <T = any>(p: string) => req<T>('DELETE', `/api/v1${p}`),
};
/** Org-scoped routes: prefix is empty when self-hosted and /orgs/:slug otherwise. */
export const oapi = {
  get: <T = any>(p: string) => req<T>('GET', `${orgBase()}${p}`),
  post: <T = any>(p: string, b?: unknown) => req<T>('POST', `${orgBase()}${p}`, b ?? {}),
  patch: <T = any>(p: string, b?: unknown) => req<T>('PATCH', `${orgBase()}${p}`, b ?? {}),
  put: <T = any>(p: string, b?: unknown) => req<T>('PUT', `${orgBase()}${p}`, b ?? {}),
  del: <T = any>(p: string) => req<T>('DELETE', `${orgBase()}${p}`),
};

/** Resumable upload (tus 1.0 subset): create, then PATCH chunks. Falls back to nothing; caller handles errors. */
export async function tusUpload(file: File, onProgress: (frac: number) => void, tags: string[] = []): Promise<any> {
  const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
  const meta = [`filename ${b64(file.name)}`, `filetype ${b64(file.type || 'application/octet-stream')}`, ...(tags.length ? [`tags ${b64(tags.join(','))}`] : [])].join(',');
  const create = await fetch(`${orgBase()}/uploads`, { method: 'POST', credentials: 'same-origin', headers: { 'Tus-Resumable': '1.0.0', 'Upload-Length': String(file.size), 'Upload-Metadata': meta } });
  if (!create.ok) throw new ApiError(create.status, (await create.json().catch(() => null))?.error?.message ?? 'Upload failed');
  const loc = create.headers.get('location')!;
  const url = loc.startsWith('http') ? new URL(loc).pathname : loc;
  const CHUNK = 8 * 1024 * 1024;
  let offset = 0;
  let last: Response | null = null;
  while (offset < file.size || (file.size === 0 && !last)) {
    const end = Math.min(file.size, offset + CHUNK);
    last = await fetch(url, { method: 'PATCH', credentials: 'same-origin', headers: { 'Tus-Resumable': '1.0.0', 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' }, body: file.slice(offset, end) });
    if (!last.ok) throw new ApiError(last.status, (await last.json().catch(() => null))?.error?.message ?? 'Upload failed');
    offset = Number(last.headers.get('upload-offset') ?? end);
    onProgress(file.size ? offset / file.size : 1);
    if (file.size === 0) break;
  }
  return { assetId: last!.headers.get('upload-asset-id') };
}

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.issues?.length ? `${e.message}: ${e.issues.map((i) => i.message).join('; ')}` : e.message;
  return e instanceof Error ? e.message : String(e);
}

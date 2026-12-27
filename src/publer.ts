import { readFile } from 'node:fs/promises';
const BASE = 'https://app.publer.com/api/v1';
const ID = /^[a-f0-9]{24}$/i;
const POST_ID = /^(?:[a-f0-9]{24}|[0-9]{1,24})$/i;
export const PUBLER_PREFIX = 'publer:';
export const NOX_HANDLE = '@Nox_alkimo';
export const NOX_SOCIAL_ID = '2084005084157911040';
export type Post = { id: string; account_id: string; state: string; text: string; scheduled_at?: string; published_at?: string; post_link?: string };
type List = {posts: Post[]; total: number | null; total_pages?: number};
type Account = { id: string; username: string; provider: string; social_id?: string | number; locked?: boolean };
export type PublerSettings = { keyFile: string; workspace: string; account: string };
export function validatePostText(text: string, url: string): void {
  if (!text.trim() || !/^https:\/\/[^\s]+$/.test(url) || text.match(/https?:\/\/[^\s]+/g)?.join('') !== url) throw new Error('Nox requires the exact HTTPS application URL once');
  if (Array.from(text.replace(/https?:\/\/[^\s]+/g, 'x'.repeat(23))).length > 280) throw new Error('Post exceeds X length');
}
export function normalizePublerState(p: Post): 'published' | 'queued' | 'failed' | 'unknown' {
  if (p.state === 'published' || p.state === 'published_posted') {
    return /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:Nox_alkimo|2084005084157911040)\/status\/\d+(?:[?#].*)?$/i.test(p.post_link ?? '') ? 'published' : 'unknown';
  }
  if (p.state === 'failed') return 'failed';
  if (p.state.startsWith('scheduled') || p.state === 'queued') return 'queued';
  return 'unknown';
}
export function schedulePayload(account: string, text: string, url: string, dueAt: string, now = Date.now()) {
  validatePostText(text, url);
  if (!ID.test(account) || !Number.isFinite(Date.parse(dueAt)) || Date.parse(dueAt) < now + 60_000) throw new Error('Invalid account or future scheduled time');
  return { bulk: { state: 'scheduled', posts: [{ networks: {twitter: {type: 'status', text}}, accounts: [{id: account, scheduled_at: dueAt}]}] } };
}
export function rollingRoom(posts: Post[], now: number, cap: number, localClaims: readonly (string | null)[] = []): number {
  const cutoff = now - 86_400_000;
  const counted = new Set(posts.filter(p => {
    const state = normalizePublerState(p);
    if (state === 'failed') return false;
    const date = Date.parse(p.published_at ?? p.scheduled_at ?? '');
    return !Number.isFinite(date) || date >= cutoff || state === 'queued';
  }).map(p => String(p.id)));
  // A local claim absent remotely may be an unconfirmed accepted write, old
  // Buffer claim, or missing provider record. Count it conservatively.
  const unconfirmed = localClaims.filter(id => !id?.startsWith(PUBLER_PREFIX) || !counted.has(id.slice(PUBLER_PREFIX.length))).length;
  return Math.max(0, Math.min(96, Math.floor(cap)) - counted.size - unconfirmed);
}
export class PublerClient {
  private blockedUntil = 0;
  constructor(private settings: PublerSettings, private fetcher = globalThis.fetch, private sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))) {
    if (!ID.test(settings.workspace) || !ID.test(settings.account) || !settings.keyFile) throw new Error('Invalid Publer configuration');
  }
  private async request<T>(path: string, method = 'GET', body?: unknown, params?: URLSearchParams): Promise<T> {
    if (Date.now() < this.blockedUntil) throw new Error('Publer rate-limit pause');
    const key = (await readFile(this.settings.keyFile, 'utf8')).trim();
    if (key.length !== 48 || key.includes('*')) throw new Error('Invalid Publer key');
    const url = new URL(BASE + path);
    if (params) url.search = params.toString();
    let response: Response;
    try {
      response = await this.fetcher(url, {method, headers:{Authorization: 'Bearer-API ' + key, 'Publer-Workspace-Id': this.settings.workspace, Accept:'application/json', 'Content-Type':'application/json'}, body: body === undefined ? undefined : JSON.stringify(body), redirect:'error', signal: AbortSignal.timeout(20_000)});
    } catch { throw new Error('Publer network error; writes must not be retried'); }
    const remaining = response.headers.get('x-ratelimit-remaining');
    if (response.status === 429 || remaining === '0') {
      const retry = Number(response.headers.get('retry-after')) || 120;
      this.blockedUntil = Date.now() + Math.max(120, retry) * 1000;
    }
    if (!response.ok) throw new Error('Publer HTTP ' + response.status);
    try { return await response.json() as T; } catch { throw new Error('Publer invalid JSON response'); }
  }
  async health() {
    const accounts = await this.request<Account[]>('/accounts');
    if (!accounts.some(a => a.id === this.settings.account && a.provider === 'twitter' && a.username.toLowerCase() === NOX_HANDLE.toLowerCase() && String(a.social_id) === NOX_SOCIAL_ID && !a.locked)) throw new Error('Nox Publer account is unavailable or mismatched');
  }
  async list(state: string, query?: string, from?: string, to?: string): Promise<Post[]> {
    const output = new Map<string, Post>();
    for (let page = 0; page < 50; page++) {
      const params = new URLSearchParams({state, 'account_ids[]': this.settings.account, page: String(page)});
      if (query) params.set('query', query);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const data = await this.request<List>('/posts', 'GET', undefined, params);
      if (!Array.isArray(data.posts)) throw new Error('Invalid Publer list pagination');
      // Dated endpoint is unpaginated (real API returns all matching rows and total:null).
      // Bound the trusted range and response size; reject unknown pagination shapes.
      const dateRange = from && to && Date.parse(to) >= Date.parse(from) && Date.parse(to)-Date.parse(from) <= 2*86_400_000;
      const unpaginated = data.total === null && page === 0 && ((!data.posts.length) || (dateRange && data.posts.length <= 500));
      if (!unpaginated && (data.total === null || !Number.isInteger(data.total) || data.total < 0)) throw new Error('Invalid Publer list pagination');
      const previousSize = output.size;
      for (const p of data.posts) {
        if (p.account_id !== this.settings.account || !POST_ID.test(String(p.id))) throw new Error('Publer list account mismatch');
        output.set(String(p.id), {...p,id:String(p.id)});
      }
      if (unpaginated || (data.total !== null && output.size >= data.total)) return [...output.values()];
      if (!data.posts.length || (page > 0 && output.size <= previousSize)) throw new Error('Publer pagination incomplete');
    }
    throw new Error('Publer pagination limit; cannot establish uniqueness/quota');
  }
  async recentPosts(now = Date.now()) {
    // All scheduled posts (including future slots), plus published in rolling window.
    const queued = await this.list('scheduled');
    const published = await this.list('published', undefined, new Date(now - 86_400_000).toISOString(), new Date(now + 86_400_000).toISOString());
    return [...new Map([...queued, ...published].map(p => [p.id, p])).values()];
  }
  async get(id: string): Promise<Post> {
    if (!POST_ID.test(id)) throw new Error('Invalid Publer ID');
    const p = await this.request<Post>('/posts/' + id);
    if (String(p.id) !== id || p.account_id !== this.settings.account) throw new Error('Publer record mismatch');
    return {...p,id:String(p.id)};
  }
  async findExact(text: string, url: string, dueAt?: string): Promise<Post | null> {
    validatePostText(text, url);
    const matches = (await this.list('all', url)).filter(p => p.text === text || p.text?.match(/https?:\/\/[^\s]+/g)?.includes(url));
    if (matches.length > 1) throw new Error('Multiple Publer URL matches');
    if (!matches.length) return null;
    const p = await this.get(matches[0].id);
    if (p.text !== text) throw new Error('Publer URL conflict or modified text');
    if (dueAt && Math.abs(Date.parse(p.scheduled_at ?? '') - Date.parse(dueAt)) > 60_000) throw new Error('Publer scheduled time mismatch');
    if (dueAt && !Number.isFinite(Date.parse(p.scheduled_at ?? '')) && normalizePublerState(p) !== 'published') throw new Error('Publer schedule time missing');
    return p;
  }
  async schedule(text: string, url: string, dueAt: string) {
    // Caller reserves DB identity before this method. Do not retry external writes.
    if (await this.findExact(text, url)) throw new Error('Publer preflight duplicate URL; refusing new post');
    const payload = schedulePayload(this.settings.account, text, url, dueAt);
    let signal = 'POST response unconfirmed';
    try {
      const job = await this.request<{job_id:string}>('/posts/schedule', 'POST', payload);
      if (!ID.test(job.job_id)) throw new Error('Invalid Publer job ID');
      signal = 'job poll timed out';
      for (let i=0; i<10; i++) {
        const status = await this.request<{status:string;payload?:{failures?:Record<string, unknown>}}>('/job_status/' + job.job_id);
        if (status.status === 'complete') {
          signal = status.payload?.failures && !Object.keys(status.payload.failures).length ? 'job complete' : 'job complete without clean failure payload';
          break;
        }
        if (['failed','interrupted'].includes(status.status)) { signal = 'job reported failed/interrupted'; break; }
        await this.sleep(1000);
      }
    } catch (error) {
      // No response body or token ever reaches logs; reasons are local/HTTP classifications.
      signal = error instanceof Error ? error.message : 'unconfirmed write';
    }
    // A real, unique, exact account/text/URL/time record is stronger evidence than
    // transient async job response. Even an ambiguous POST can be recovered by
    // GET alone. Never issue another POST for this reservation.
    for (let j=0; j<3; j++) {
      try {
        const p = await this.findExact(text,url,dueAt);
        if (p && (normalizePublerState(p) === 'queued' || normalizePublerState(p) === 'published')) return p;
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unconfirmed read';
        throw new Error('Publer write held (' + signal + '); verification: ' + reason);
      }
      await this.sleep(1500);
    }
    throw new Error('Publer write held (' + signal + '); exact record unavailable, no retry');
  }
}

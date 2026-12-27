import { readFile } from 'node:fs/promises';

const BASE = 'https://app.publer.com/api/v1';
const ACCOUNT = '6b3119f635998a42fe2e60fc';
const WORKSPACE = '6b31168e35998a42fe2e581d';
const USERNAME = '@MevricNews';
const idPattern = /^[a-f0-9]{24}$/i;
type Post = { id: string; account_id: string; text: string; state: string; post_link?: string };
type Job = { status: string; payload?: { failures?: Record<string, unknown> } };
export type PublerState = 'queued' | 'published' | 'failed';
export class PublerError extends Error {
  constructor(message: string, public readonly retryAt?: number) { super(message); }
}
export function normalizePostState(p: Post): PublerState {
  // A completed job is not a public tweet. Verify a real X status link for this handle.
  if (['published', 'published_posted'].includes(p.state) && p.post_link) {
    const link = new URL(p.post_link);
    if (link.protocol === 'https:' && ['x.com','twitter.com','www.x.com','www.twitter.com'].includes(link.hostname)
      && /^\/(?:MevricNews|1737725812030185472)\/status\/\d+\/?$/i.test(link.pathname)) return 'published';
  }
  if (p.state === 'failed') return 'failed';
  if (/^scheduled(?:_|$)/.test(p.state) || p.state === 'queued') return 'queued';
  throw new PublerError('Unverified Publer state; refusing to count as published');
}
export function publerConfig() {
  if (process.env.PUBLER_ACCOUNT_ID !== ACCOUNT || process.env.PUBLER_WORKSPACE_ID !== WORKSPACE
    || process.env.PUBLER_EXPECTED_USERNAME !== USERNAME || !process.env.PUBLER_KEY_FILE)
    throw new PublerError('Incorrect or missing Mevric Publer identity or key-file configuration');
  const cutoverAt = Date.parse(process.env.MEVRIC_PUBLER_CUTOVER_AT ?? '');
  if (!Number.isFinite(cutoverAt) || cutoverAt > Date.now()) throw new PublerError('Set MEVRIC_PUBLER_CUTOVER_AT to the approved cutover UTC timestamp');
  if (process.env.MEVRIC_MEDIA_APPROVED === 'true') throw new PublerError('Mevric Publer uses text and original source URLs only; explicit media upload not supported');
  return { keyFile: process.env.PUBLER_KEY_FILE, cutoverAt };
}
export class MevricPubler {
  constructor(private keyFile: string, private fetcher = globalThis.fetch, private sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))) {}
  private async request<T>(path: string, body?: unknown, params?: Record<string, string>): Promise<T> {
    const key = (await readFile(this.keyFile, 'utf8')).trim();
    if (key.length !== 48 || key.includes('*')) throw new PublerError('Invalid Publer key');
    const url = new URL(BASE + path);
    if (params) for (const [k,v] of Object.entries(params)) url.searchParams.append(k,v);
    const headers: Record<string,string> = { 'Authorization': 'Bearer-API ' + key, 'Publer-Workspace-Id': WORKSPACE, 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await this.fetcher(url, { method: body === undefined ? 'GET' : 'POST',
        headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000), redirect: 'error' });
    } catch { throw new PublerError('Publer transport failure; outcome unknown'); }
    if (response.status === 429) {
      const header = response.headers.get('Retry-After');
      const value = header && /^\d+$/.test(header) ? Number(header) * 1000 + Date.now() : Date.parse(header || '');
      throw new PublerError('Publer quota reached; hold all requests', Math.max(Date.now() + 120_000, Number.isFinite(value) ? value : 0));
    }
    if (!response.ok) throw new PublerError('Publer HTTP ' + response.status);
    try { return await response.json() as T; } catch { throw new PublerError('Publer invalid JSON; outcome unknown'); }
  }
  async health() {
    const rows = await this.request<Array<{id:string;username:string;provider:string;locked?:boolean}>>('/accounts');
    if (!Array.isArray(rows) || !rows.some(a => a.id === ACCOUNT && a.username === USERNAME && a.provider === 'twitter' && !a.locked))
      throw new PublerError('Publer account identity verification failed');
  }
  async get(id: string, text: string) {
    if (!idPattern.test(id)) throw new PublerError('Invalid Publer post ID');
    const p = await this.request<Post>('/posts/' + id);
    if (p.id !== id || p.account_id !== ACCOUNT || p.text !== text) throw new PublerError('Publer post identity/text mismatch');
    return { id, state: normalizePostState(p), link: p.post_link };
  }
  async findExact(text: string, sourceUrl: string) {
    const response = await this.request<{posts: Post[]}>('/posts', undefined, {state:'all','account_ids[]':ACCOUNT,query:sourceUrl});
    if (!Array.isArray(response.posts)) throw new PublerError('Publer list not verified');
    const rows = response.posts.filter(p => p.account_id === ACCOUNT && p.text === text);
    if (rows.length > 1) throw new PublerError('Duplicate Publer records; manual review required');
    if (rows.length === 1) return this.get(rows[0].id, text);
  }
  async submit(text: string, sourceUrl: string, onJob: (id: string) => void) {
    // At most one account, one record, with a known-valid short future schedule.
    // Avoid the immediate endpoint until its result format has been verified.
    const scheduled_at = new Date(Date.now() + 180_000).toISOString();
    const payload = {bulk:{state:'scheduled',posts:[{networks:{twitter:{type:'status',text}},accounts:[{id:ACCOUNT,scheduled_at}]}]}};
    const { job_id } = await this.request<{job_id:string}>('/posts/schedule', payload);
    if (!idPattern.test(job_id)) throw new PublerError('Publer creation returned no valid job ID; outcome unknown');
    onJob(job_id);
    for(let i=0;i<20;i++) {
      const job = await this.request<Job>('/job_status/' + job_id);
      if (job.status === 'complete') {
        if (!job.payload?.failures || Object.keys(job.payload.failures).length) throw new PublerError('Publer job not confirmed or rejected');
        for (let j=0;j<5;j++) {
          const result = await this.findExact(text, sourceUrl);
          if (result) return result;
          await this.sleep(1000);
        }
        throw new PublerError('Completed job has no verified post record; do not retry');
      }
      if (['failed','interrupted'].includes(job.status)) throw new PublerError('Publer job failed; do not retry automatically');
      await this.sleep(1000);
    }
    throw new PublerError('Publer job timed out; do not retry');
  }
}

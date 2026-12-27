import { config } from './config.js';
import { db, rowToJob } from './db.js';
import { generatePost } from './posts.js';
import { evaluateJobPost, shouldSkipForHistory } from './post-quality.js';
import { diversifyJobCandidates, postedJobHistory, selectJobCandidates } from './job-selection.js';
import { noxJobRejection } from './job-policy.js';
import { logger } from './logger.js';
import { nextCustomDueAt } from './schedule.js';
import { bufferCreatePostPayload, bufferDeletePostPayload, bufferGetPostPayload, classifyBufferPostResponse } from './buffer.js';
import { clampJobsPerCycle, nextRequestWaitMs, parseRetryAfterSeconds } from './throttle.js';
import { PublerClient, normalizePublerState, rollingRoom, validatePostText, PUBLER_PREFIX } from './publer.js';
import { jobSlotsToday, newsToEvictForJobs } from './queue-slots.js';

type Network = 'x' | 'linkedin';
const BUFFER_API = 'https://api.buffer.com';
let lastBufferSyncAt = 0;
const publerEnabled = config.xProvider === 'publer';
const publer = publerEnabled ? new PublerClient(config.publer) : null;
function xEnabled() { return publerEnabled || Boolean(config.buffer.x); }
function publerCap(): number {
  // Legacy Buffer defaults 42/50 do not silently reduce Publer capacity;
  // an explicitly configured positive cap still takes precedence.
  const explicitJobCap = process.env.MAX_POSTS_PER_DAY_X === undefined ? 96 : config.daily.x || 96;
  const explicitChannelCap = process.env.MAX_X_POSTS_PER_DAY === undefined ? 96 : config.daily.xTotal || 96;
  return Math.min(config.publer.maxPostsPer24h, explicitJobCap, explicitChannelCap);
}
function localPublerClaims(): (string | null)[] {
  return (db.prepare("SELECT provider_id FROM publications WHERE network='x' AND (status='queued' OR (status='published' AND (julianday(created_at)>=julianday('now','-24 hours') OR julianday(due_at)>=julianday('now','-24 hours'))))").all() as {provider_id:string|null}[]).map(row=>row.provider_id);
}
function publerRoomFromDb(): number {
  return Math.max(0,publerCap()-localPublerClaims().length);
}
function unresolvedPublerWrites(): number {
  return (db.prepare("SELECT count(*) n FROM publications WHERE network='x' AND status='queued' AND provider_id LIKE 'publer:pending:%'").get() as {n:number}).n;
}
async function reconcilePubler() {
  const summary = { published: 0, queued: 0, failed: 0 };
  if (!publer) return summary;
  const rows = db.prepare("SELECT p.id,p.provider_id,p.text,p.due_at,j.url FROM publications p JOIN jobs j ON j.id=p.job_id WHERE p.network='x' AND p.status='queued' AND p.provider_id LIKE 'publer:%' ORDER BY CASE WHEN p.provider_id LIKE 'publer:pending:%' THEN 0 ELSE 1 END, julianday(p.due_at) ASC LIMIT ?").all(Math.max(4,config.bufferSyncMaxPosts)) as Array<{id:number;provider_id:string;text:string;due_at:string;url:string}>;
  for (const row of rows) {
    try {
      const post = row.provider_id.startsWith('publer:pending:') ? await publer.findExact(row.text,row.url,row.due_at) : await publer.get(row.provider_id.slice(PUBLER_PREFIX.length));
      if (!post || post.text !== row.text) { summary.queued++; continue; }
      const state = normalizePublerState(post);
      if (state === 'published' || state === 'failed') {
        db.prepare("UPDATE publications SET provider_id=?,status=?,error=? WHERE id=? AND status='queued'").run(PUBLER_PREFIX+post.id,state,state==='failed'?'Publer explicitly failed; no automatic replay':null,row.id);
        summary[state]++;
      } else {
        if (state === 'queued') db.prepare("UPDATE publications SET provider_id=?,error=NULL WHERE id=? AND status='queued'").run(PUBLER_PREFIX+post.id,row.id);
        summary.queued++;
      }
    } catch (error) { summary.queued++; logger.warn('Publer reconciliation deferred; existing records retained: '+(error instanceof Error ? error.message : 'unknown')); break; }
  }
  return summary;
}
let bufferBlockedUntil = 0;
let lastBufferRequestAt = 0;

export class BufferRateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Buffer rate limited; retry after ${retryAfterSeconds}s`);
    this.name = 'BufferRateLimitError';
  }
}

function ensureBufferAvailable(): void {
  const remainingMs = bufferBlockedUntil - Date.now();
  if (remainingMs > 0) throw new BufferRateLimitError(Math.ceil(remainingMs / 1000));
}

export async function bufferRequest(body: object): Promise<unknown> {
  if (!config.buffer.token) throw new Error('BUFFER_ACCESS_TOKEN is missing');
  ensureBufferAvailable();
  const waitMs = nextRequestWaitMs(lastBufferRequestAt || null, Date.now(), config.bufferMinRequestGapMs);
  if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
  lastBufferRequestAt = Date.now();
  const response = await fetch(BUFFER_API, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${config.buffer.token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('retry-after'));
    bufferBlockedUntil = Date.now() + retryAfterSeconds * 1000;
    throw new BufferRateLimitError(retryAfterSeconds);
  }
  if (!response.ok) throw new Error(`Buffer API ${response.status} ${response.statusText}`);
  return response.json();
}

// Provider confirmation is mandatory; passing a due date is not a publication.
export function settleLocallyDuePublications(_nowMs = Date.now(), _graceMinutes = 10): number { return 0; }

export async function syncBufferPublications(force = false): Promise<{ published: number; queued: number; failed: number }> {
  const now = Date.now();
  if (publerEnabled) return reconcilePubler();
  const minIntervalMs = config.bufferSyncMinIntervalMinutes * 60_000;
  if (!force && lastBufferSyncAt && now - lastBufferSyncAt < minIntervalMs) {
    logger.info(`Buffer sync skipped: last sync was less than ${config.bufferSyncMinIntervalMinutes} minutes ago`);
    return { published: 0, queued: jobQueuedCount('x') + jobQueuedCount('linkedin') + newsQueuedCount('x'), failed: 0 };
  }
  lastBufferSyncAt = now;
  const rows = db.prepare(`SELECT kind,id,provider_id FROM (SELECT 'jobs' kind,id,provider_id,created_at FROM publications WHERE status='queued' AND provider_id IS NOT NULL AND provider_id NOT LIKE 'publer:%' UNION ALL SELECT 'news' kind,id,provider_id,created_at FROM news_publications WHERE status='queued' AND provider_id IS NOT NULL AND provider_id NOT LIKE 'publer:%') ORDER BY created_at ASC LIMIT ?`).all(config.bufferSyncMaxPosts) as Array<{ kind: 'jobs' | 'news'; id: number; provider_id: string }>;
  const summary = { published: 0, queued: 0, failed: 0 };
  for (const row of rows) {
    const table = row.kind === 'jobs' ? 'publications' : 'news_publications';
    const updatePublished = db.prepare(`UPDATE ${table} SET status='published',error=NULL WHERE id=? AND status='queued'`);
    const updateMissing = db.prepare(`UPDATE ${table} SET error=? WHERE id=? AND status='queued'`);
    const updateFailed = db.prepare(`UPDATE ${table} SET status='failed',error=? WHERE id=? AND status='queued'`);
    try {
      const state = classifyBufferPostResponse(await bufferRequest(bufferGetPostPayload(row.provider_id)));
      if (state.kind === 'published') { updatePublished.run(row.id); summary.published++; }
      else if (state.kind === 'queued') summary.queued++;
      else if (state.kind === 'missing') { updateMissing.run(`Buffer history unavailable: ${state.message}`, row.id); summary.queued++; }
      else { updateFailed.run(state.message, row.id); summary.failed++; }
    } catch (error) {
      if (error instanceof BufferRateLimitError) {
        logger.warn(`${error.message}; stopping Buffer sync`);
        summary.queued++;
        break;
      }
      logger.warn(`Buffer sync deferred for ${row.provider_id}: ${error instanceof Error ? error.message : String(error)}`);
      summary.queued++;
    }
  }
  if (rows.length) logger.info(`Buffer sync: ${summary.published} published, ${summary.queued} queued, ${summary.failed} failed (${rows.length}/${config.bufferSyncMaxPosts} checked)`);
  return summary;
}

let lastCustomDueAtMs: number | null = null;

export async function createBufferPost(text: string, channelId: string): Promise<{ id: string; dueAt?: string }> {
  const dueAt = nextCustomDueAt(Date.now(), lastCustomDueAtMs, config.postSpacingMinutes, config.postLeadMinutes);
  lastCustomDueAtMs = Date.parse(dueAt);
  const payload = await bufferRequest(bufferCreatePostPayload(text, channelId, dueAt)) as { errors?: Array<{ message?: string }>; data?: { createPost?: { post?: { id: string; dueAt?: string }; message?: string } } };
  const error = payload.errors?.map(item => item.message).filter(Boolean).join('; ') || payload.data?.createPost?.message;
  const post = payload.data?.createPost?.post;
  if (error || !post?.id) throw new Error(error || 'Buffer API returned no post ID');
  return post;
}

export async function deleteBufferPost(id: string): Promise<void> {
  const payload = await bufferRequest(bufferDeletePostPayload(id)) as {
    errors?: Array<{ message?: string }>;
    data?: { deletePost?: { id?: string; message?: string } | null };
  };
  const error = payload.errors?.map(item => item.message).filter(Boolean).join('; ') || payload.data?.deletePost?.message;
  if (error && !/post not found/i.test(error)) throw new Error(error);
}

export function jobQueuedCount(network: Network): number {
  const row = db.prepare(`SELECT count(*) n FROM publications WHERE network=? AND status='queued'`).get(network) as { n: number };
  return row.n;
}

export function newsQueuedCount(network: Network): number {
  const row = db.prepare(`SELECT count(*) n FROM news_publications WHERE network=? AND status='queued'`).get(network) as { n: number };
  return row.n;
}

export function dailyJobCount(network: Network): number {
  return (db.prepare(`SELECT count(*) n FROM publications WHERE network=? AND status IN ('published','queued') AND created_at >= datetime('now','start of day')`).get(network) as { n: number }).n;
}

export function dailyNewsCount(): number {
  return (db.prepare(`SELECT count(*) n FROM news_publications WHERE network='x' AND status IN ('published','queued') AND created_at >= datetime('now','start of day')`).get() as { n: number }).n;
}

function markEvicted(table: 'publications' | 'news_publications', id: number, reason: string): void {
  db.prepare(`UPDATE ${table} SET status='failed',error=? WHERE id=? AND status='queued'`).run(reason, id);
}

async function dropQueuedRow(table: 'publications' | 'news_publications', id: number, providerId: string | null, reason: string): Promise<void> {
  if (!providerId || providerId.startsWith(PUBLER_PREFIX)) throw new Error('Cannot safely evict unconfirmed or Publer record');
  if (providerId) {
    try { await deleteBufferPost(providerId); }
    catch (error) {
      if (error instanceof BufferRateLimitError) throw error;
      throw error;
    }
  }
  markEvicted(table, id, reason);
}

export function unpublishedJobCount(network: Network): number {
  return (db.prepare(`SELECT count(*) n FROM jobs j WHERE status='active' AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.job_id=j.id AND p.network=? AND p.status IN ('published','queued'))`).get(network) as { n: number }).n;
}

export async function makeRoomForJobPosts(jobsWanted: number): Promise<number> {
  if (publerEnabled || config.queueCapacity <= 0) return 0;
  let evicted = 0;
  const reason = 'evicted: free Buffer slot for a job announcement';
  while (evicted < 50) {
    const needed = newsToEvictForJobs({
      capacity: config.queueCapacity,
      reserve: config.reserve,
      jobQueued: jobQueuedCount('x'),
      newsQueued: newsQueuedCount('x'),
      jobsWanted,
    });
    if (!needed) break;
    const row = db.prepare(`SELECT id, provider_id AS providerId FROM news_publications WHERE network='x' AND status='queued' ORDER BY created_at ASC LIMIT 1`).get() as { id: number; providerId: string | null } | undefined;
    if (!row) break;
    await dropQueuedRow('news_publications', row.id, row.providerId, reason);
    evicted++;
  }
  while (evicted < 50) {
    const slots = jobSlotsToday({
      capacity: config.queueCapacity,
      reserve: config.reserve,
      jobQueued: jobQueuedCount('x'),
      newsQueued: newsQueuedCount('x'),
      jobsToday: dailyJobCount('x'),
      maxJobsPerDay: config.daily.x,
    });
    if (slots > 0) break;
    const cutoff = `-${config.staleQueueHours} hours`;
    const staleNews = db.prepare(`SELECT id, provider_id AS providerId, created_at AS createdAt FROM news_publications WHERE network='x' AND status='queued' AND created_at < datetime('now', ?) ORDER BY created_at ASC LIMIT 1`).get(cutoff) as { id: number; providerId: string | null; createdAt: string } | undefined;
    const staleJob = db.prepare(`SELECT id, provider_id AS providerId, created_at AS createdAt FROM publications WHERE network='x' AND status='queued' AND created_at < datetime('now', ?) ORDER BY created_at ASC LIMIT 1`).get(cutoff) as { id: number; providerId: string | null; createdAt: string } | undefined;
    const pickNews = staleNews && (!staleJob || staleNews.createdAt <= staleJob.createdAt);
    const row = pickNews ? staleNews : staleJob;
    if (!row) break;
    await dropQueuedRow(pickNews ? 'news_publications' : 'publications', row.id, row.providerId, `evicted: queued longer than ${config.staleQueueHours}h`);
    evicted++;
  }
  if (evicted) logger.info(`Freed ${evicted} Buffer X slots for job announcements`);
  return evicted;
}

export async function publish(dryRunFlag = false) {
  const dry = dryRunFlag || config.dryRun;
  if (!dry) await syncBufferPublications(false);
  // Widen candidate pool, and rotate hiring companies instead of endlessly
  // retrying the same 40 top-scored offers every 20 minutes.
  const recentCompanies = db.prepare(`SELECT j.company AS company FROM publications p JOIN jobs j ON j.id=p.job_id WHERE p.network='x' AND p.status IN ('published','queued') ORDER BY datetime(coalesce(p.due_at,p.created_at)) DESC LIMIT 25`).all() as Array<{company:string}>;
  const candidates = selectJobCandidates<any>(db, Math.max(1500, config.jobsPerCycle * 20), publerEnabled);
  const approvedBoards = [...config.boards.greenhouse, ...config.boards.lever, ...config.boards.ashby];
  const rejected = new Map<string, number>();
  const eligibleRows = candidates.filter(row => {
    const reason = noxJobRejection(rowToJob(row), approvedBoards);
    if (!reason) return true;
    rejected.set(reason, (rejected.get(reason) ?? 0) + 1);
    return false;
  });
  logger.info(`Nox technical/verified employer policy: ${eligibleRows.length}/${candidates.length} eligible; exclusions ${JSON.stringify(Object.fromEntries(rejected))}`);
  const rows = diversifyJobCandidates(eligibleRows, recentCompanies);
  // If all available posts are from companies used in the last two posts,
  // deliberately stop here instead of retrying hundreds of blocked ads.
  if (xEnabled() && rows.length) {
    const history = postedJobHistory(db, 'x');
    if (rows.every(row => history.lastTwo.some(last => last.company.trim().toLowerCase() === String(row.company).trim().toLowerCase()))) {
      logger.info('Nox rotation paused: all eligible companies occur in the previous two posts (max 1 post per 3)');
      return;
    }
  }
  const emitted: Record<Network, number> = { x: 0, linkedin: 0 };
  const dailyCount = Object.fromEntries((['x', 'linkedin'] as Network[]).map(network => [network, dailyJobCount(network)])) as Record<Network, number>;
  let publerRoom = publerEnabled ? publerRoomFromDb() : 0;
  let latestPublerDue: number | null = null;
  if (publer && !dry) {
    if (unresolvedPublerWrites()) { logger.warn('Unconfirmed Publer write remains; pausing Nox new posts until reconciled'); return; }
    await publer.health();
    const remotePosts = await publer.recentPosts();
    publerRoom = Math.min(publerRoom, rollingRoom(remotePosts, Date.now(), publerCap(), localPublerClaims()));
    const localDue = (db.prepare("SELECT MAX(julianday(due_at)) n FROM publications WHERE network='x' AND status='queued'").get() as {n:number|null}).n;
    const remoteDue = remotePosts.filter(p=>normalizePublerState(p)==='queued').map(p=>Date.parse(p.scheduled_at ?? '')).filter(Number.isFinite);
    latestPublerDue = Math.max(0, ...remoteDue, localDue ? (localDue-2440587.5)*86400000 : 0) || null;
  }
  if (!dry) {
    const jobsWanted = config.daily.x === 0 ? config.jobsPerCycle : Math.max(0, config.daily.x - dailyCount.x);
    await makeRoomForJobPosts(jobsWanted);
  }
  for (const row of rows) for (const network of ['x', 'linkedin'] as Network[]) {
    if (!(network === 'x' ? xEnabled() : !publerEnabled && Boolean(config.buffer.linkedin))) continue; // Nox is X-only; do not generate unused LinkedIn copy.
    const slots = network === 'x' && publerEnabled ? Math.min(publerRoom-emitted.x, clampJobsPerCycle(config.jobsPerCycle)-emitted.x) : network === 'x'
      ? jobSlotsToday({
        capacity: config.queueCapacity,
        reserve: config.reserve,
        jobQueued: jobQueuedCount('x'),
        newsQueued: newsQueuedCount('x'),
        jobsToday: dailyCount.x + emitted.x,
        newsToday: dailyNewsCount(),
        maxJobsPerDay: config.daily.x,
        maxXPostsPerDay: config.daily.xTotal,
        maxPerCycle: clampJobsPerCycle(config.jobsPerCycle),
        emittedThisCycle: emitted.x,
      })
      : jobSlotsToday({
        capacity: config.queueCapacity,
        reserve: config.reserve,
        jobQueued: jobQueuedCount('linkedin'),
        newsQueued: 0,
        jobsToday: dailyCount.linkedin + emitted.linkedin,
        maxJobsPerDay: config.daily.linkedin,
        maxPerCycle: clampJobsPerCycle(config.jobsPerCycle),
        emittedThisCycle: emitted.linkedin,
      });
    if (slots <= 0) continue;
    const verdict = evaluateJobPost(rowToJob(row));
    if (!verdict.ok) {
      if (!dry && verdict.kind === 'permanent') {
        db.prepare(`INSERT INTO publications(job_id,network,status,text,error,created_at) VALUES(?,?,'skipped','',?,?) ON CONFLICT(job_id,network) DO UPDATE SET status='skipped',error=excluded.error,created_at=excluded.created_at`).run(row.id, network, verdict.reason, new Date().toISOString());
        logger.info(`Skipping ${network} job ${row.id}: ${verdict.reason}`);
      }
      continue;
    }
    const job = verdict.job;
    // Two independent windows: 14-day company/title dedupe and the last two
    // actual jobs (even if older than 14 days) for the strict 1-of-3 rule.
    const { recent, lastTwo } = postedJobHistory(db, network);
    // Enforce one per three posts and 14-day title+company dedupe BEFORE
    // formatting; X uses a single deterministic English template.
    const preflightSkip = shouldSkipForHistory(job, '', recent, lastTwo);
    if (preflightSkip) {
      logger.info(`Deferring ${network} job ${row.id}: ${preflightSkip}`);
      continue;
    }
    const text = await generatePost(job, network);
    const historySkip = shouldSkipForHistory(job, text, recent, lastTwo);
    if (historySkip) {
      if (!dry && historySkip.startsWith('permanent:')) {
        db.prepare(`INSERT INTO publications(job_id,network,status,text,error,created_at) VALUES(?,?,'skipped',?,?,?) ON CONFLICT(job_id,network) DO UPDATE SET status='skipped',error=excluded.error,created_at=excluded.created_at`).run(row.id, network, text, historySkip, new Date().toISOString());
      }
      logger.info(`Deferring ${network} job ${row.id}: ${historySkip}`);
      continue;
    }
    emitted[network]++;
    if (dry) { logger.info(`[DRY RUN] ${network}:\n${text}`); continue; }
    if (network === 'x' && publer) {
      // Only a new unique job is eligible; reserve atomically BEFORE the external write.
      validatePostText(text, job.url);
      const dueAt = nextCustomDueAt(Date.now(), latestPublerDue, config.publer.spacingMinutes, Math.max(2, config.postLeadMinutes));
      if (Date.parse(dueAt) > Date.now() + config.publer.horizonMinutes * 60_000) { logger.warn('Publer queue horizon reached; no stale backlog scheduled'); return; }
      const result = db.prepare("INSERT INTO publications(job_id,network,status,text,provider_id,error,created_at,due_at) VALUES(?,'x','queued',?,?,'Publer write unconfirmed; never retry automatically',?,?) ON CONFLICT(job_id,network) DO NOTHING").run(row.id,text,'publer:pending:'+row.id,new Date().toISOString(),dueAt);
      if (!result.changes) continue;
      try {
        const post = await publer.schedule(text,job.url,dueAt);
        db.prepare("UPDATE publications SET provider_id=?,error=NULL WHERE job_id=? AND network='x' AND provider_id=?").run(PUBLER_PREFIX+post.id,row.id,'publer:pending:'+row.id);
        latestPublerDue = Date.parse(dueAt);
        logger.info('Publer verified Nox scheduled job '+row.id+' for '+dueAt);
      } catch (error) {
        logger.error('Publer write not confirmed for Nox job '+row.id+'; held for reconciliation, no retry: '+(error instanceof Error ? error.message : 'unknown'));
        return;
      }
      continue;
    }
    const channelId = config.buffer[network];
    if (!channelId) { logger.error(`Skipping ${network}: BUFFER_${network === 'x' ? 'X' : 'LINKEDIN'}_CHANNEL_ID is missing`); continue; }
    try {
      let post;
      try {
        post = await createBufferPost(text, channelId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (network !== 'x' || !/scheduled posts limit reached/i.test(message)) throw error;
        logger.warn('Buffer scheduled-post cap hit; evicting news to queue a job');
        await makeRoomForJobPosts(1);
        post = await createBufferPost(text, channelId);
      }
      db.prepare(`INSERT INTO publications(job_id,network,status,text,provider_id,created_at,due_at) VALUES(?,?,'queued',?,?,?,?) ON CONFLICT(job_id,network) DO UPDATE SET status='queued',text=excluded.text,provider_id=excluded.provider_id,error=NULL,created_at=excluded.created_at,due_at=excluded.due_at`).run(row.id, network, text, post.id, new Date().toISOString(), post.dueAt ?? null);
      logger.info(`Buffer scheduled ${network} job ${row.id} as ${post.id}${post.dueAt ? ` for ${post.dueAt}` : ''}`);
    } catch (error) {
      if (error instanceof BufferRateLimitError) {
        logger.warn(`${error.message}; stopping job publication cycle without marking additional posts failed`);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      db.prepare(`INSERT INTO publications(job_id,network,status,text,error,created_at) VALUES(?,?,'failed',?,?,?) ON CONFLICT(job_id,network) DO UPDATE SET status='failed',error=excluded.error,created_at=excluded.created_at`).run(row.id, network, text, message, new Date().toISOString());
      logger.error(`Buffer failed ${network} job ${row.id}: ${message}`);
    }
  }
}

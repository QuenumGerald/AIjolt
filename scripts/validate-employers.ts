/**
 * Read-only ATS inventory/health check. No DB, publisher, provider key, or external
 * service state changes. Validate existing boards or candidate official ATS URLs.
 * Candidates are never installed automatically: review employer identity first.
 */
import fs from 'node:fs/promises';
import { config } from '../src/config.js';
import { isTechnicalRole, jobCity, formatNoxPost } from '../src/job-policy.js';
import { inferCountry } from '../src/normalize.js';
import { boardFromOfficialUrl, mergeEmployerBoards } from '../src/employer-registry.js';
import type { BoardConfig } from '../src/types.js';

const configured = [...config.boards.greenhouse, ...config.boards.lever, ...config.boards.ashby];
const args = process.argv.slice(2);
const candidatePath = args[0] === '--candidates' ? args[1] : undefined;
if (args.length && (!candidatePath || args.length !== 2)) {
  throw new Error('Usage: npm run boards:validate -- [--candidates /path/to/official-boards.json]');
}
const candidates: BoardConfig[] = candidatePath
  ? (JSON.parse(await fs.readFile(candidatePath, 'utf8')) as Array<{ company: string; url: string }>).map(({ company, url }) => {
    const board = boardFromOfficialUrl(url, company);
    if (!board) throw new Error(`Unsupported official ATS URL for ${company}: ${url}`);
    return board;
  }) : [];
const existingKeys = new Set(configured.map(board => `${board.source}/${board.id.toLowerCase()}`));
const existingCompanies = new Set(configured.map(board => board.company.toLowerCase()));
const boards = candidatePath
  ? mergeEmployerBoards([], candidates).filter(b => !existingKeys.has(`${b.source}/${b.id.toLowerCase()}`) && !existingCompanies.has(b.company.toLowerCase()))
  : mergeEmployerBoards([], configured);
const checkedAt = new Date();
type Result = Record<string, unknown> & { status: number | 'error'; source: string; id: string; company: string };
const report: Result[] = [];
let nextSlot = 0;
let pauseUntil = 0;
let index = 0;
const rateLimit = async () => {
  const slot = Math.max(Date.now(), nextSlot, pauseUntil);
  nextSlot = slot + 1000;
  if (slot > Date.now()) await new Promise(resolve => setTimeout(resolve, slot - Date.now()));
  if (pauseUntil > Date.now()) await new Promise(resolve => setTimeout(resolve, pauseUntil - Date.now()));
};
const worker = async () => {
  while (index < boards.length) {
    const board = boards[index++];
    const id = encodeURIComponent(board.id);
    const url = board.source === 'greenhouse'
      ? `https://boards-api.greenhouse.io/v1/boards/${id}/jobs`
      : board.source === 'lever'
        ? `https://api.lever.co/v0/postings/${id}?mode=json`
        : `https://api.ashbyhq.com/posting-api/job-board/${id}`;
    await rateLimit();
    try {
      const response = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'AIJolt/0.1 (+public job-board inventory)' }, signal: AbortSignal.timeout(20000), redirect: 'error' });
      if (response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        const seconds = Number(retryAfter);
        const delay = retryAfter && Number.isFinite(seconds) ? seconds * 1000 : retryAfter && !Number.isNaN(Date.parse(retryAfter)) ? Date.parse(retryAfter) - Date.now() : 60000;
        pauseUntil = Math.max(pauseUntil, Date.now() + Math.max(delay, 60000));
      }
      if (!response.ok) {
        report.push({ ...board, status: response.status, health: response.status === 404 || response.status === 410 ? 'missing' : 'unavailable' });
        continue;
      }
      const payload = await response.json() as any;
      const rows = board.source === 'lever' ? payload : payload.jobs;
      if (!Array.isArray(rows)) throw new Error('Unexpected public ATS response');
      const jobs = rows.map((row: any) => ({
        title: row.title ?? row.text ?? '',
        location: row.location?.name ?? row.location ?? row.categories?.location ?? '',
        url: row.absolute_url ?? row.hostedUrl ?? row.jobUrl ?? '',
        date: row.updated_at ?? row.publishedAt ?? (row.createdAt ? new Date(row.createdAt).toISOString() : undefined),
      })).filter(job => typeof job.title === 'string' && typeof job.url === 'string' && typeof job.location === 'string');
      const technical = jobs.filter(j => isTechnicalRole(j.title) && /^https:\/\/[^\s]+$/.test(j.url));
      const eligible = [...new Map(technical.filter(j => jobCity(j.location) && config.allowedCountries.has(inferCountry(j.location)) && formatNoxPost({ ...j, company: board.company, salary: null })).map(j => [j.url, j])).values()];
      const reportedWithin = (days: number) => eligible.filter(j => j.date && Date.parse(j.date) >= checkedAt.getTime() - days * 86400_000 && Date.parse(j.date) <= checkedAt.getTime());
      report.push({ ...board, status: 200, health: eligible.length ? 'active-eligible' : rows.length ? 'no-eligible' : 'empty', total: rows.length, technical: technical.length, eligible: eligible.length, reportedWithin7Days: reportedWithin(7).length, reportedWithin14Days: reportedWithin(14).length, example: eligible[0]?.url });
    } catch (error) {
      report.push({ ...board, status: 'error', health: 'unavailable', error: error instanceof Error ? error.message : String(error) });
    }
  }
};
await Promise.all([worker(), worker()]);
const results = report.sort((a, b) => `${a.source}/${a.id}`.localeCompare(`${b.source}/${b.id}`));
console.log(JSON.stringify({ checkedAt: checkedAt.toISOString(), candidateOnly: Boolean(candidatePath), note: 'Active candidates require employer identity review; Greenhouse dates are updated_at, not original publication dates. Counts are potential offers, not guaranteed publishable quota.', results }, null, 2));

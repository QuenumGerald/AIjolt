import type { BoardConfig, Source } from './types.js';

/** Source identity is provider + board token, not a mutable display name. */
export function mergeEmployerBoards(configured: BoardConfig[], additions: BoardConfig[]): BoardConfig[] {
  const seen = new Set<string>();
  return [...configured, ...additions].filter(board => {
    const key = `${board.source}/${board.id.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function employerBoards(entries: readonly string[], source: Source): BoardConfig[] {
  return entries.map(entry => {
    const [id, company] = entry.split('|');
    return { source, id, company };
  });
}

/** Only accept URLs on official supported job-board hosts. No guessed domains. */
export function boardFromOfficialUrl(url: string, company: string): BoardConfig | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !company.trim()) return null;
    const path = parsed.pathname.split('/').filter(Boolean);
    let id: string | undefined;
    let source: Source;
    switch (parsed.hostname.toLowerCase()) {
      case 'boards.greenhouse.io':
      case 'job-boards.greenhouse.io':
        source = 'greenhouse'; id = path[0]; break;
      case 'boards-api.greenhouse.io':
        if (path[0] !== 'v1' || path[1] !== 'boards') return null;
        source = 'greenhouse'; id = path[2]; break;
      case 'jobs.lever.co':
        source = 'lever'; id = path[0]; break;
      case 'api.lever.co':
        if (path[0] !== 'v0' || path[1] !== 'postings') return null;
        source = 'lever'; id = path[2]; break;
      case 'jobs.ashbyhq.com':
        source = 'ashby'; id = path[0]; break;
      case 'api.ashbyhq.com':
        if (path[0] !== 'posting-api' || path[1] !== 'job-board') return null;
        source = 'ashby'; id = path[2]; break;
      default: return null;
    }
    if (!id || !/^[a-z0-9][a-z0-9._-]{0,100}$/i.test(id)) return null;
    return { source, id, company: company.trim() };
  } catch { return null; }
}

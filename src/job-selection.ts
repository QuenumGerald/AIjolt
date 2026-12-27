/** Rank relevant job offers while giving lesser-shown companies a fair turn. */
export function diversifyJobCandidates<T extends { company: string; score: number }>(
  rows: readonly T[], recent: readonly { company: string }[],
): T[] {
  const companyKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
  const counts = new Map<string, number>();
  for (const item of recent) {
    const key = companyKey(item.company);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // A few points of ranking penalty per recently shown job preserve AI
  // relevance while preventing a single large hiring board monopolizing X.
  const effective = (row: T) => row.score - 2.5 * (counts.get(companyKey(row.company)) ?? 0);
  return [...rows].sort((a, b) => effective(b) - effective(a) || b.score - a.score);
}


import type Database from 'better-sqlite3';

// Give every company a turn before filling additional slots from large boards.
export function selectJobCandidates<T>(db: Database.Database, limit: number, freshOnly = false): T[] {
  return db.prepare(`WITH ranked AS (
    SELECT j.*, ROW_NUMBER() OVER (
      PARTITION BY lower(trim(j.company)) ORDER BY j.score DESC, j.id ASC
    ) AS company_rank
    FROM jobs j WHERE j.status='active'
      ${freshOnly ? "AND julianday(j.last_seen_at) >= julianday('now','-24 hours') AND julianday(j.first_seen_at) >= julianday('now','-7 days') AND (j.posted_at IS NULL OR julianday(j.posted_at) >= julianday('now','-14 days'))" : ''}
      AND NOT EXISTS (
      SELECT 1 FROM publications p WHERE p.job_id=j.id AND ${freshOnly ? '1=1' : "p.status IN ('published','queued','skipped')"}
    )
  ) SELECT * FROM ranked ORDER BY company_rank ASC, score DESC, id ASC LIMIT ?`).all(limit) as T[];
}

export type PostedJobIdentity = { company: string; title: string; url: string; text: string };

/** All-time last two posts for rotation; exactly 14 days of posts for title dedupe. */
export function postedJobHistory(db: Database.Database, network: 'x' | 'linkedin', now = Date.now()): {
  recent: PostedJobIdentity[];
  lastTwo: PostedJobIdentity[];
} {
  const select = `SELECT j.company,j.title,j.url,p.text FROM publications p JOIN jobs j ON j.id=p.job_id WHERE p.network=? AND p.status IN ('published','queued')`;
  const order = ` ORDER BY julianday(coalesce(p.due_at,p.created_at)) DESC, p.id DESC`;
  const since = new Date(now - 14 * 86400_000).toISOString();
  const recent = db.prepare(`${select} AND julianday(coalesce(p.due_at,p.created_at)) >= julianday(?)${order}`)
    .all(network, since) as PostedJobIdentity[];
  const lastTwo = db.prepare(`${select}${order} LIMIT 2`).all(network) as PostedJobIdentity[];
  return { recent, lastTwo };
}

/**
 * Discover supported ATS URLs from explicitly supplied public company career
 * pages, with human-reviewed company identity. Never automatically activates
 * a candidate. Only public HTTPS GETs; no follow-up crawling or credentials.
 */
import fs from 'node:fs/promises';
import { boardFromOfficialUrl } from '../src/employer-registry.js';
const path = process.argv[2];
if (!path || process.argv.length !== 3) throw new Error('Usage: npm run boards:discover -- /path/to/employer-careers.json');
const input = JSON.parse(await fs.readFile(path, 'utf8')) as Array<{ company: string; url: string }>;
const candidates = new Map<string, { company: string; url: string }>();
for (const { company, url } of input) {
  try {
    const direct = boardFromOfficialUrl(url, company);
    if (direct) {
      candidates.set(`${direct.source}/${direct.id.toLowerCase()}`, { company, url });
      continue;
    }
    const career = new URL(url);
    if (career.protocol !== 'https:' || career.username || career.password || career.port || !company.trim()) throw new Error('Only explicit public HTTPS career URLs are supported');
    const response = await fetch(career, { headers: { accept: 'text/html', 'user-agent': 'AIJolt/0.1 (+public job-board inventory)' }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
    if (response.status === 429) { console.error(`${company}: rate-limited; stopping discovery, retry later`); break; }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const html = await response.text();
    const urls = [response.url, ...html.matchAll(/https:\/\/(?:boards\.greenhouse\.io|job-boards\.greenhouse\.io|boards-api\.greenhouse\.io|jobs\.lever\.co|api\.lever\.co|jobs\.ashbyhq\.com|api\.ashbyhq\.com)\/[^\s<>"'\\]+/gi)].map(x => typeof x === 'string' ? x : x[0]);
    for (const found of urls) {
      const board = boardFromOfficialUrl(found, company);
      if (board) candidates.set(`${board.source}/${board.id.toLowerCase()}`, { company, url: found.split('?')[0] });
    }
  } catch (error) {
    console.error(`${company}: ${error instanceof Error ? error.message : String(error)}`);
  }
  await new Promise(resolve => setTimeout(resolve, 1200));
}
console.log(JSON.stringify([...candidates.values()], null, 2));

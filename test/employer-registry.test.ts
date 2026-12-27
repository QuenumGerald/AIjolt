import { describe, expect, it } from 'vitest';
import { expandedGreenhouseEmployers, verifiedLeverEmployers, verifiedAshbyEmployers } from '../src/verified-employers.js';
import { config, verifiedGreenhouseEmployers } from '../src/config.js';
import { boardFromOfficialUrl, employerBoards, mergeEmployerBoards } from '../src/employer-registry.js';
describe('official employer ATS registry', () => {
  it('recognizes supported official board URLs', () => {
    expect(boardFromOfficialUrl('https://job-boards.greenhouse.io/stripe/jobs/1', 'Stripe')).toEqual({ source: 'greenhouse', id: 'stripe', company: 'Stripe' });
    expect(boardFromOfficialUrl('https://jobs.lever.co/zoox', 'Zoox')).toEqual({ source: 'lever', id: 'zoox', company: 'Zoox' });
    expect(boardFromOfficialUrl('https://jobs.ashbyhq.com/openai', 'OpenAI')).toEqual({ source: 'ashby', id: 'openai', company: 'OpenAI' });
    expect(boardFromOfficialUrl('https://api.ashbyhq.com/posting-api/job-board/openai', 'OpenAI')).toEqual({ source: 'ashby', id: 'openai', company: 'OpenAI' });
  });
  it('rejects unknown ATS providers, unsafe URLs and invalid board paths', () => {
    for (const url of ['https://job-boards.greenhouse.io.evil.test/stripe', 'http://jobs.lever.co/zoox', 'https://user:pw@jobs.lever.co/zoox', 'https://jobs.ashbyhq.com/', 'https://api.lever.co/other/zoox', 'https://jobs.smartrecruiters.com/company']) {
      expect(boardFromOfficialUrl(url, 'Unknown')).toBeNull();
    }
  });
  it('deduplicates within ATS, preserving explicitly configured employers', () => {
    const configured = employerBoards(['STRIPE|Stripe configured'], 'greenhouse');
    const additional = employerBoards(['stripe|Stripe', 'databricks|Databricks'], 'greenhouse');
    expect(mergeEmployerBoards(configured, additional)).toEqual([...configured, additional[1]]);
  });
  it('includes the verified expansion across all three ATS without duplicating companies', () => {
    const employers = [...verifiedGreenhouseEmployers, ...expandedGreenhouseEmployers, ...verifiedLeverEmployers, ...verifiedAshbyEmployers];
    const names = employers.map(entry => entry.split('|')[1].toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(expandedGreenhouseEmployers.length).toBeGreaterThan(20);
    expect(verifiedLeverEmployers.length).toBeGreaterThan(5);
    expect(verifiedAshbyEmployers.length).toBeGreaterThan(40);
    expect(config.boards.ashby.some(b => b.id === 'openai')).toBe(true);
    expect(config.boards.lever.some(b => b.id === 'zoox')).toBe(true);
    expect(config.boards.greenhouse.some(b => b.id === 'waymo')).toBe(true);
  });
});

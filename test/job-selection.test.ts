import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { diversifyJobCandidates, selectJobCandidates } from '../src/job-selection.js';

describe('diverse job selection', () => {
  it('still honors AI quality scores, but surfaces companies not recently featured', () => {
    const pool = [
      { company:'Anthropic', title:'AI Researcher', score:85 },
      { company:'Reddit', title:'Staff ML Engineer', score:82 },
      { company:'Scale AI', title:'Applied AI Engineer', score:68 },
      { company:'CoreWeave', title:'ML Engineer', score:66 },
    ];
    const recent = [
      ...Array.from({length:9},()=>({company:'Anthropic'})),
      ...Array.from({length:6},()=>({company:'Reddit'})),
    ];
    const ranked = diversifyJobCandidates(pool,recent);
    expect(ranked[0].company).toBe('Scale AI');
    expect(ranked.slice(0,3).map(j=>j.company)).toContain('CoreWeave');
    expect(ranked.at(-1)?.company).toBe('Anthropic');
    expect(pool[0].company).toBe('Anthropic'); // does not mutate inputs
    expect(ranked).toHaveLength(pool.length);
  });

  it('allows a strong job from a repeated company when it is still the best candidate', () => {
    const result=diversifyJobCandidates([
      {company:'Roblox',title:'Principal ML Engineer',score:95},
      {company:'Other',title:'ML Intern',score:55},
    ],[{company:'Roblox'}]);
    expect(result[0].company).toBe('Roblox');
  });

  it('normalizes company labels for recent-frequency ranking', () => {
    const result=diversifyJobCandidates([
      {company:'Reddit  ',score:70},
      {company:'Figma',score:69},
    ],[{company:'  reddit'}]);
    expect(result[0].company).toBe('Figma');
  });
});

describe('company-balanced candidate pool', () => {
  it('includes small boards before the highest scoring company fills the limit', () => {
    const db = new Database(':memory:');
    try {
      db.exec('CREATE TABLE jobs(id INTEGER PRIMARY KEY, company TEXT, score REAL, status TEXT); CREATE TABLE publications(job_id INTEGER, status TEXT);');
      const insert = db.prepare("INSERT INTO jobs VALUES(?,?,?,'active')");
      for (let i=1;i<=20;i++) insert.run(i,'Large employer',100-i);
      insert.run(21,'Small employer',50);
      insert.run(22,'Another employer',40);
      insert.run(23,'Already published',99);
      db.exec("INSERT INTO publications VALUES(23,'published')");
      const rows = selectJobCandidates<{company:string; id:number}>(db,3);
      expect(rows.map(row=>row.company)).toEqual(['Large employer','Small employer','Another employer']);
      expect(rows[0].id).toBe(1);
    } finally { db.close(); }
  });
});
it('Publer migration selects recently collected, previously untouched jobs only', () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE jobs(id INTEGER PRIMARY KEY,company TEXT,score REAL,status TEXT,last_seen_at TEXT,first_seen_at TEXT,posted_at TEXT); CREATE TABLE publications(job_id INTEGER,status TEXT);");
  db.exec("INSERT INTO jobs VALUES (1,'Recent',99,'active',datetime('now'),datetime('now'),NULL),(2,'Stale',100,'active',datetime('now','-2 days'),datetime('now'),NULL),(3,'Old',100,'active',datetime('now'),datetime('now','-10 days'),NULL),(4,'Unknown Buffer outcome',100,'active',datetime('now'),datetime('now'),NULL); INSERT INTO publications VALUES(4,'failed')");
  expect(selectJobCandidates<{id:number}>(db,100,true).map(x=>x.id)).toEqual([1]); db.close();
});

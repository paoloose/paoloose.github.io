// GitHub contribution calendar, read at build time from the public calendar page
// (https://github.com/users/<user>/contributions, no token needed).
// Falls back to data/contributions.cache.json when GitHub is unreachable.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import config from '../../data/projects.config.json';

export interface Day { date: string; level: 0 | 1 | 2 | 3 | 4; count: number }
export interface Calendar {
  total: number;          // contributions in the last year
  days: Day[];            // oldest first
  weeks: (Day | null)[][]; // columns of 7 (sun..sat), nulls pad the first/last week
  busiest: Day | null;
  streak: number;         // current streak in days (today or yesterday counts)
  fetched: string;        // ISO timestamp
}

const CACHE = new URL('data/contributions.cache.json', pathToFileURL(process.cwd() + '/'));

function parse(html: string): Pick<Calendar, 'total' | 'days'> {
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const n = /^(\d[\d,]*) contribution/.exec(m[2]!.trim());
    counts.set(m[1]!, n ? Number(n[1]!.replace(/,/g, '')) : 0);
  }
  const days: Day[] = [];
  for (const m of html.matchAll(/<td\b[^>]*>/g)) {
    const tag = m[0];
    const date = /data-date="([\d-]+)"/.exec(tag)?.[1];
    const level = /data-level="(\d)"/.exec(tag)?.[1];
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    if (!date || level === undefined) continue;
    days.push({ date, level: Number(level) as Day['level'], count: (id && counts.get(id)) || 0 });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  const totalText = /id="js-contribution-activity-description"[^>]*>\s*([\d,]+)\s+contribution/.exec(html)?.[1];
  const total = totalText ? Number(totalText.replace(/,/g, '')) : days.reduce((s, d) => s + d.count, 0);
  return { total, days };
}

function shape({ total, days }: Pick<Calendar, 'total' | 'days'>, fetched: string): Calendar {
  const weeks: (Day | null)[][] = [];
  let week: (Day | null)[] = [];
  if (days.length) {
    const lead = new Date(days[0]!.date + 'T12:00:00Z').getUTCDay();
    week = Array(lead).fill(null);
  }
  for (const d of days) {
    week.push(d);
    if (week.length === 7) { weeks.push(week); week = []; }
  }
  if (week.length) weeks.push([...week, ...Array(7 - week.length).fill(null)]);

  const busiest = days.reduce<Day | null>((b, d) => (!b || d.count > b.count ? d : b), null);
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i]!.count > 0) streak++;
    else if (i === days.length - 1) continue; // today may still be empty
    else break;
  }
  return { total, days, weeks, busiest, streak, fetched };
}

let memo: Promise<Calendar> | undefined;

export function getContributions(): Promise<Calendar> {
  return (memo ??= (async () => {
    try {
      const res = await fetch(`https://github.com/users/${config.user}/contributions`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (personal site build)', Accept: 'text/html' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parse(await res.text());
      if (parsed.days.length < 300) throw new Error(`only ${parsed.days.length} days parsed`);
      const cal = shape(parsed, new Date().toISOString());
      // only touch the cache when the data changed, so builds don't leave the repo dirty
      const days = cal.days.map((d) => [d.date, d.level, d.count]);
      const prev = await readFile(CACHE, 'utf8').then((t) => JSON.parse(t)).catch(() => null);
      if (!prev || prev.total !== cal.total || JSON.stringify(prev.days) !== JSON.stringify(days)) {
        await writeFile(CACHE, JSON.stringify({ total: cal.total, fetched: cal.fetched, days }) + '\n').catch(() => {});
      }
      return cal;
    } catch (err) {
      console.warn(`[contributions] using data/contributions.cache.json (${(err as Error).message})`);
      try {
        const c = JSON.parse(await readFile(CACHE, 'utf8')) as { total: number; fetched: string; days: [string, Day['level'], number][] };
        return shape({ total: c.total, days: c.days.map(([date, level, count]) => ({ date, level, count })) }, c.fetched);
      } catch {
        return shape({ total: 0, days: [] }, new Date().toISOString());
      }
    }
  })());
}

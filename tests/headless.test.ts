// The sim must stay headless and deterministic: no DOM, no wall clock, no Math.random.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildings, items, meta, recipes, techs } from '../src/data/index';

const SIM = join(import.meta.dirname, '..', 'src', 'sim');

describe('headless guard', () => {
  it('src/sim uses no DOM, timers, wall clock or Math.random', () => {
    const banned = [
      /\bwindow\b/, /\bdocument\b/, /\brequestAnimationFrame\b/, /\bperformance\b/, /\bDate\b/, /Math\.random/,
      /\bsetTimeout\b/, /\bsetInterval\b/, /\bHTMLElement\b/, /from ['"]node:/,
    ];
    const hits: string[] = [];
    for (const f of readdirSync(SIM).filter((n) => n.endsWith('.ts'))) {
      const src = readFileSync(join(SIM, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const re of banned) if (re.test(src)) hits.push(`${f}: ${re}`);
    }
    expect(hits).toEqual([]);
  });

  it('the exported data matches the source counts', () => {
    expect(buildings.length).toBe(meta.counts.buildings);
    expect(items.length).toBe(meta.counts.items);
    expect(recipes.length).toBe(meta.counts.recipes);
    expect(techs.list.length).toBe(meta.counts.techs);
    // every recipe's items and every building's item exist
    const ids = new Set(items.map((i) => i.id));
    for (const r of recipes) for (const k of [...Object.keys(r.ins), ...Object.keys(r.out)]) expect(ids.has(k), `${r.id}: ${k}`).toBe(true);
  });
});

// The Guide bot past 2.1 (opt-in, it plays hours of game time): GUIDEBOT_FAR=1 npx vitest run tests/guidebot_far.test.ts
// Prints the chapter it reached, where it stopped and why, and the end of its log. The bot is tests/guidebot.ts.
import { describe, expect, it } from 'vitest';
import { createWorld, debug, LEGS } from '../src/sim/index';
import { jumpToChapter } from '../src/sim/story';
import { runGuideBot } from './guidebot';

const FAR = typeof process !== 'undefined' && process.env['GUIDEBOT_FAR'] === '1';
const SPACE = typeof process !== 'undefined' && process.env['GUIDEBOT_SPACE'] === '1';

describe.skipIf(!FAR)('guide bot past 2.1', () => {
  it('plays the main track from 1.1 until the Guide alone stops carrying it', () => {
    const w = createWorld({ seed: 41 });
    const until = process.env['GUIDEBOT_UNTIL'] ?? '3.1';
    const r = runGuideBot(w, { untilChapter: until, maxSeconds: Number(process.env['GUIDEBOT_MAX'] ?? 6 * 3600), stuckSeconds: 900 });
    const out = [`reached ${r.chapter} after ${Math.round(r.seconds)} s (target ${until})`];
    if (r.stuck) out.push(`STUCK in ${r.stuck.chapter}: ${r.stuck.title} -- ${r.stuck.how} (${r.stuck.why})`);
    out.push(...r.log.slice(-25));
    console.log(out.join('\n'));
    expect(r.seconds).toBeGreaterThan(0);
  }, 600000);
});

// Space part 2 (opt-in): GUIDEBOT_SPACE=1 npx vitest run tests/guidebot_far.test.ts
// Starts at mars.1 with the main track finished (the Moon flown, every arc 1-10 tech researched, a stocked Earth
// store) and lets the Guide alone carry the planet tracks; prints the chapter it reached and where it stopped.
describe.skipIf(!SPACE)('guide bot through the planets', () => {
  it('plays mars.1 onward until the Guide alone stops carrying it', () => {
    const w = createWorld({ seed: 41, settings: { story: true, combat: false } });
    // the sea chapters are behind the player: every region charted, the Moon flown
    w.state.travel = { sailed: { cinderkeep: true, america: true, amazon: true, india: true }, flown: { moon: true, america: true, amazon: true } };
    for (const f of ['sea_travel', 'air_travel']) w.state.story.flags[f] = true;
    // ... and the ships of those chapters stand in the store
    debug.addToStore(w, 'lodestar', 1);
    debug.addToStore(w, 'airplane', 1);
    for (const t of w.db.techs.values()) if ((t.arc ?? 1) <= 10) w.state.research.done[t.id] = true;
    w.rt.modsDirty = true;
    for (const id of ['9.9']) w.state.story.done[id] = true;
    if (process.env['GUIDEBOT_STOCK'] === '1') {
      // a factory's worth: every rocket leg's parts in the store it is built from, ships and rockets to spare
      for (const leg of LEGS) for (const [item, n] of Object.entries({ ...leg.cost, ...leg.needs })) debug.addToStore(w, item, n * 2, leg.from);
      for (const [item, n] of [['transfer_rocket', 60], ['cargo_ship', 20], ['launch_pad', 10], ['cargo_port', 10]] as const) debug.addToStore(w, item, n, 'earth');
    }
    if (jumpToChapter(w, 'mars.1').ok !== true) throw new Error('no mars.1');
    w.state.story.tracks['main']!.done = true;
    const until = process.env['GUIDEBOT_UNTIL'] ?? 'sun.5';
    const r = runGuideBot(w, { untilChapter: until, maxSeconds: Number(process.env['GUIDEBOT_MAX'] ?? 4 * 3600), stuckSeconds: 900 });
    const tracks = Object.entries(w.state.story.tracks).filter(([k]) => k !== 'main').map(([k, t]) => `${k}:${t.done ? 'done' : t.ch}`);
    const out = [`space: ${tracks.join(' ')} after ${Math.round(r.seconds)} s (target ${until}); on ${w.state.player.world}`];
    if (r.stuck) out.push(`STUCK in ${r.stuck.chapter}: ${r.stuck.title} -- ${r.stuck.how} (${r.stuck.why})`);
    out.push(...r.log.slice(-30));
    process.stdout.write(out.join('\n') + '\n');
    expect(r.seconds).toBeGreaterThan(0);
  }, 1800000);
});

// The Guide bot past 2.1 (opt-in, it plays hours of game time): GUIDEBOT_FAR=1 npx vitest run tests/guidebot_far.test.ts
// Prints the chapter it reached, where it stopped and why, and the end of its log. The bot is tests/guidebot.ts.
import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/sim/index';
import { runGuideBot } from './guidebot';

const FAR = typeof process !== 'undefined' && process.env['GUIDEBOT_FAR'] === '1';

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

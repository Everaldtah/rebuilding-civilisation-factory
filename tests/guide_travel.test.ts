// The Guide carries a player through the sailing chapters (5.1 to 8.3) and the first Moon flight (9.2): the guide bot
// does only what nextStep() says (its do-its: sail, travel, launch; place; walk to the marked landmark).
import { describe, expect, it } from 'vitest';
import { createWorld, debug, type World } from '../src/sim/index';
import { visitedAreas } from '../src/sim/areas';
import { jumpToChapter } from '../src/sim/story';
import { runGuideBot } from './guidebot';
import { must } from './helpers';

function at(ch: string, setup: (w: World) => void): World {
  const w = createWorld({ seed: 11, settings: { story: true, storms: false, combat: false } });
  setup(w);
  w.rt.modsDirty = true;
  must(jumpToChapter(w, ch));
  return w;
}

describe('the Guide abroad', () => {
  it('5.1, 6.1, 7.1, 8.3: sails to Cinderkeep and on to North America, flies to South America, sails home by sea', () => {
    const w = at('5.1', (x) => {
      x.state.research.done['shipbuilding'] = true;
      x.state.research.done['aviation'] = true;
      x.state.story.flags['sea_travel'] = true;
      x.state.story.flags['air_travel'] = true;
      debug.addToStore(x, 'lodestar', 1);
      debug.addToStore(x, 'airplane', 1);
    });
    const log: string[] = [];
    // each chapter's travel objective from where the last one left the player (the others are not about travel)
    for (const [ch, next, where] of [['5.1', '5.2', 'cinderkeep'], ['6.1', '6.2', 'america'], ['7.1', '7.2', 'amazon'], ['8.3', '8.4', 'earth']] as const) {
      if (w.state.story.tracks['main']!.ch !== ch) must(jumpToChapter(w, ch));
      const r = runGuideBot(w, { untilChapter: next, maxSeconds: w.state.tick / w.db.hz + 1500, stuckSeconds: 600 });
      log.push(...r.log);
      if (process.env.GT_LOG) console.log(r.log.slice(-12).join('\n'));
      // the bot went there (it may have gone on: the chapter's later steps can send it elsewhere, sulfur at Cinderkeep)
      expect(w.state.player.world === where || visitedAreas(w).includes(where)).toBe(true);
      const i = w.db.chapters.get(ch)!.objectives.findIndex((o) => o.kind === 'travel');
      expect(w.state.story.done[ch] === true || (w.state.story.tracks['main']!.prog[i] ?? 0) >= 1).toBe(true);
    }
    expect(log.join('\n')).toMatch(/landfall after/);
    expect(w.state.travel?.sailed['cinderkeep']).toBe(true);
    expect(w.state.travel?.sailed['america']).toBe(true);
  });

  it('9.2: to Cinderkeep, the pad, the Moon Rocket to the launch site, launch, fly the gates, land', () => {
    const w = at('9.2', (x) => {
      for (const t of ['shipbuilding', 'moon_landing']) x.state.research.done[t] = true;
      x.state.story.flags['sea_travel'] = true;
      x.state.story.flags['launch'] = true;
      debug.addToStore(x, 'lodestar', 1);
      debug.give(x, 'moon_rocket', 1);
      debug.give(x, 'launch_pad', 1);
      x.state.travel = { sailed: { cinderkeep: true }, flown: {} };
    });
    const r = runGuideBot(w, { untilChapter: '9.3', maxSeconds: 3000, stuckSeconds: 600 });
    expect(r.log.join('\n')).toMatch(/flight: land/);
    expect(w.state.story.done['9.2']).toBe(true);
    expect(w.state.player.world).toBe('moon');
    expect(w.state.disc['lunar_regolith']).toBe(true);
  });
});

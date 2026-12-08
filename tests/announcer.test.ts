/**
 * The match-day sound pass of 1.9.0.0: the stadium announcer's lines (which line, when) and
 * the home crowd's reaction at the final whistle, read off real matches. None of it may
 * change a result.
 */
import { describe, expect, it } from 'vitest';
import { setupWithBench } from './helpers/spatialFixtures';
import { createSpatial, spatialFinished, stepSpatial } from '../src/sim/spatial/engine';
import { PERIOD } from '../src/sim/spatial/types';
import { MomentWatch, type Moment } from '../src/ui/career/matchMoments';
import { addedFor, introFor, linesFor, paFor, type Occasion, type PaCue } from '../src/ui/career/announcer';
import { fullTimeFor } from '../src/ui/career/matchSound';
import tuning from '../src/data/tuning/atmosphere.json';
import clubs from '../src/data/clubs.json';
import { fileSize } from './helpers/node.mjs';

const HOME = 'crowncaster-city';

/** Plays a match, collecting the announcer's cues as the screen would see them. */
function listen(seed: string, extraTime = false): { cues: PaCue[]; goals: number } {
  const setup = { ...setupWithBench(), extraTime };
  const m = createSpatial(setup, seed, 'fine');
  const watch = new MomentWatch();
  watch.skip(m);
  const cues: PaCue[] = [];
  let added = m.added;
  let period = m.period;
  for (let k = 0; k < 400_000 && !spatialFinished(m); k++) {
    stepSpatial(m);
    const fresh: Moment[] = [];
    watch.observe(m, fresh);
    for (const mo of fresh) cues.push(...paFor(mo, m.period, HOME));
    if (m.period !== period) {
      period = m.period;
      added = m.added;
    } else if (m.added !== added) {
      if (added < 0) {
        const c = addedFor(m.clockMs, m.added);
        if (c) cues.push(c);
      }
      added = m.added;
    }
  }
  return { cues, goals: m.goalLog.length };
}

describe('the stadium announcer', () => {
  const { cues, goals } = listen('pa1');
  const ids = cues.map((c) => c.id);

  it('calls every goal, half-time and full time once, in match order', () => {
    expect(cues.filter((c) => c.kind === 'goal')).toHaveLength(goals);
    expect(ids.filter((i) => i === 'half')).toHaveLength(1);
    expect(ids.filter((i) => i === 'full')).toHaveLength(1);
    expect(ids.at(-1)).toBe('full');
    for (let i = 1; i < cues.length; i++) expect(cues[i].ms).toBeGreaterThanOrEqual(cues[i - 1].ms);
  });

  it('reads the added-time board in both halves', () => {
    const boards = cues.filter((c) => c.kind === 'added');
    expect(boards.length).toBeGreaterThanOrEqual(2);
    for (const b of boards) expect(b.id).toMatch(/^added-[1-6]$/);
    expect(cues.findIndex((c) => c.kind === 'added')).toBeLessThan(ids.indexOf('half'));
  });

  it('names the home club for a home goal and stays neutral for the visitors', () => {
    const goalAt = { ms: 1000, scorer: 9, assist: -1, ownGoal: false, header: false, score: [1, 0] as [number, number] };
    expect(paFor({ kind: 'goal', side: 0, ...goalAt }, PERIOD.FIRST, HOME)).toEqual([{ ms: 1000, id: `goal-${HOME}`, kind: 'goal' }]);
    expect(paFor({ kind: 'goal', side: 1, ...goalAt }, PERIOD.FIRST, HOME)[0].id).toBe('goal-away');
  });

  it('announces extra time and penalties in a level playoff', () => {
    for (const seed of ['pa2', 'pa3', 'pa4', 'pa5', 'pa6', 'pa7', 'pa8', 'pa9']) {
      const r = listen(seed, true).cues.map((c) => c.id);
      if (!r.includes('extra')) continue;
      expect(r.indexOf('extra')).toBeLessThan(r.indexOf('full'));
      if (r.includes('pens')) expect(r.indexOf('pens')).toBeGreaterThan(r.indexOf('extra'));
      return;
    }
    throw new Error('no seed went to extra time');
  }, 60_000);

  it('only reads boards of one to six minutes', () => {
    expect(addedFor(5, 0)).toBeNull();
    expect(addedFor(5, -1)).toBeNull();
    expect(addedFor(5, 1)?.id).toBe('added-1');
    expect(addedFor(5, 9)?.id).toBe('added-6');
  });

  it('welcomes the crowd, then names the occasion and the rain', () => {
    const o: Occasion = { homeId: HOME, stage: 'league', derby: false, intro: true };
    expect(introFor(o, false)).toEqual([`welcome-${HOME}`]);
    expect(introFor({ ...o, derby: true }, true)).toEqual([`welcome-${HOME}`, 'derby', 'rain']);
    expect(introFor({ ...o, stage: 'semiFinal', derby: true }, false)).toEqual([`welcome-${HOME}`, 'playoff']);
    expect(introFor({ ...o, stage: 'final' }, false)).toEqual([`welcome-${HOME}`, 'final']);
    expect(linesFor({ ...o, intro: false }, true)).not.toContain(`welcome-${HOME}`);
  });

  it('has tuning for every kind of line', () => {
    for (const k of Object.keys(tuning.announcer.afterS)) {
      expect(tuning.announcer.staleS).toHaveProperty(k);
      expect(tuning.announcer.prio).toHaveProperty(k);
    }
    // The goal and the whistle outrank the minor lines, which they may cut short.
    expect(tuning.announcer.prio.goal).toBeGreaterThan(tuning.announcer.prio.sub);
    expect(tuning.announcer.prio.full).toBeGreaterThan(tuning.announcer.prio.added);
  });

  it('has a welcome and a goal call for every club', () => {
    const all = new Set(clubs.flatMap((c) => linesFor({ homeId: c.id, stage: 'final', derby: true, intro: true }, true)));
    for (const c of clubs) {
      expect(all.has(`welcome-${c.id}`)).toBe(true);
      expect(all.has(`goal-${c.id}`)).toBe(true);
    }
  });

  it('has a recorded file for every line, and the whole voice stays small', () => {
    const all = new Set(clubs.flatMap((c) => linesFor({ homeId: c.id, stage: 'final', derby: true, intro: true }, true)));
    all.add('playoff');
    all.add('derby');
    for (const c of clubs) all.add(`welcome-${c.id}`);
    let bytes = 0;
    for (const id of all) {
      const size = fileSize(`public/${tuning.announcer.folder}${id}.mp3`);
      expect(size, id).toBeGreaterThan(0);
      bytes += size;
    }
    expect(all.size).toBe(49);
    // A match loads only the dozen or so lines it could need, as it opens.
    expect(bytes).toBeLessThan(2_200_000);
  });
});

describe('the crowd at full time', () => {
  const F = tuning.sound.fullTime;
  it('roars a home win, louder for a big one, a beat after the whistle', () => {
    expect(fullTimeFor(90, 2, 1)).toEqual([expect.objectContaining({ key: 'roar', gain: F.win, delayS: F.afterS })]);
    expect(fullTimeFor(90, 4, 0)[0].gain).toBe(F.bigWin);
  });
  it('applauds a draw and groans then boos a loss', () => {
    expect(fullTimeFor(90, 1, 1)).toEqual([expect.objectContaining({ key: 'roar', gain: F.draw })]);
    const loss = fullTimeFor(90, 0, 2);
    expect(loss.map((c) => c.key)).toEqual(['groan', 'boo']);
    expect(loss[1].delayS).toBeGreaterThan(loss[0].delayS ?? 0);
  });
  it('follows the shootout, not the level score', () => {
    expect(fullTimeFor(90, 1, 1, true)[0].key).toBe('roar');
    expect(fullTimeFor(90, 1, 1, false)[0].key).toBe('groan');
  });
});

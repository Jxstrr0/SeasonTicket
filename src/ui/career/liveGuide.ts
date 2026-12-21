/**
 * The first-match guide: teaches the one thing the game is about, changing a match while it is
 * being played. It waits for the owner to do each step (play, change something, play on) instead
 * of showing a card to close. This file is only the rules of which step comes next; the app acts
 * on it (src/ui/career/app.ts, syncGuide) and views/career/live.ts draws it.
 *
 * It is the first-time tip `live`: one record in `seasonticket.tips`, so it shows once per
 * device, stays away when tips are off, and comes back when tips are switched on again.
 */
import tipsData from '../../data/help/tips.json';

/** play: tap Play. watch: a few seconds of play. change: make one. again: play on. look: watch it work. */
export type GuideStep = 'play' | 'watch' | 'change' | 'again' | 'look';

/** How long the match runs before the guide stops it, and how long the last line stays (ms). */
export const GUIDE_MS: Partial<Record<GuideStep, number>> = { watch: tipsData.guide.watchMs, look: tipsData.guide.lookMs };
/** The same first spell without the pitch, where a minute takes a third of a second. */
export const GUIDE_TEXT_MS = tipsData.guide.watchTextMs;

export interface GuideMoment {
  /** The match is being played right now. */
  running: boolean;
  /** Changes can still be made (not full time, not penalties, not in the coach's hands). */
  open: boolean;
}

/** The step to show now, given the one that was showing; null when the guide is over. */
export function guideStep(step: GuideStep, now: GuideMoment): GuideStep | null {
  if (!now.open) return null;
  if (step === 'play') return now.running ? 'watch' : 'play';
  // Any stop will do: the guide's own, the owner's, or an injury.
  if (step === 'watch') return now.running ? 'watch' : 'change';
  if (step === 'again') return now.running ? 'look' : 'again';
  return step;
}

/** The line for a step; `panel` is the changes panel that is open, if any. */
export function guideText(step: GuideStep, panel: 'none' | 'subs' | 'tactics', daily: boolean): string {
  const t = tipsData.guide;
  if (step === 'play') return daily ? t.playDaily : t.play;
  if (step === 'change') return panel === 'none' ? t.change : t[panel];
  return t[step];
}

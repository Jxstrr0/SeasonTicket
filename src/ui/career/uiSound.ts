/**
 * When the menus make a sound (Stage 7.2). Each render boils what is on screen down to a few
 * facts; comparing them with the last render's says what just appeared: a knock for a visitor,
 * the phone for a new offer or deadline-day call, a page for the newspaper and cameras for the
 * press pack; since 1.9.0.0 chimes as the season review opens (a fanfare when the club won
 * something) and a sad fall when the club is lost. Pure, so it is tested without a browser.
 */
export interface CueState {
  /** A visitor's event card is open, or a visitor is waiting at the office door. */
  visitor: boolean;
  /** The press conference card is open. */
  press: boolean;
  /** Offers for the club's players waiting on the owner. */
  bids: number;
  /** Deadline-day calls waiting to be answered. */
  calls: number;
  /** The News tab is open. */
  news: boolean;
  /** The season review is open. */
  review?: boolean;
  /** The season just ended won the league or the playoffs. */
  trophy?: boolean;
  /** The game-over screen is open. */
  gameOver?: boolean;
}

export type Cue = 'knock' | 'ring' | 'page' | 'cameras' | 'chime' | 'fanfare' | 'sorrow';

/** The sounds for what changed between two renders (none on the first). */
export function cuesFor(prev: CueState | null, next: CueState): Cue[] {
  if (!prev) return [];
  const out: Cue[] = [];
  if (next.gameOver && !prev.gameOver) return ['sorrow'];
  if (next.review && !prev.review) return [next.trophy ? 'fanfare' : 'chime'];
  if (next.press && !prev.press) out.push('cameras');
  else if (next.visitor && !prev.visitor) out.push('knock');
  if (next.bids > prev.bids || next.calls > prev.calls) out.push('ring');
  if (next.news && !prev.news) out.push('page');
  return out;
}

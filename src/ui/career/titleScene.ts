/**
 * The 3D half of the title backdrop (titleBackdrop.ts): the Stadium tab's view in its
 * floodlit night, turning slowly. Loaded only when the title screen shows with graphics on.
 */
import CAREER from '../../data/tuning/career.json';
import type { QualityTier } from '../../render/quality';
import { createStadiumView } from '../../render/stadium/view';
import type { StadiumSnapshot } from '../../render/stadium/types';

const TITLE_GREEN = '#1d5a3c';
const TITLE_CREAM = '#ede0bc';
/** The game's own mark, the ticket that is a pitch (public/icons/icon.svg), plain and square-on. */
const TITLE_CREST = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 116 392 280" style="background:${TITLE_GREEN}">
  <path d="M94 156H230a26 26 0 0 0 52 0H418a14 14 0 0 1 14 14V342a14 14 0 0 1-14 14H282a26 26 0 0 0-52 0H94a14 14 0 0 1-14-14V170a14 14 0 0 1 14-14z" fill="${TITLE_CREAM}"/>
  <path d="M256 192V320M80 206H132V306H80M432 206H380V306H432M302 256a46 46 0 1 1-92 0a46 46 0 1 1 92 0" fill="none" stroke="${TITLE_GREEN}" stroke-width="13"/>
</svg>`;

export interface TitleSceneHandle {
  readonly tier: QualityTier;
  update(ground: StadiumSnapshot | null): void;
  dispose(): void;
}

/** Before any career: a two-tier ground under roofs, in the game's own colours (bottle green and programme cream). */
export function defaultGround(): StadiumSnapshot {
  const stand = { level: 3, roof: 2, boxRows: 1 };
  return {
    name: 'Longlight Park',
    clubName: 'Season Ticket',
    abbr: 'ST',
    primary: TITLE_GREEN,
    secondary: TITLE_CREAM,
    crestSvg: TITLE_CREST,
    stands: { west: { ...stand, level: 4 }, north: { ...stand }, east: { ...stand }, south: { ...stand } },
    corners: { nw: 2, ne: 2, se: 2, sw: 2 },
    upgrades: { floodlights: 2, videoBoard: 1, signage: 1, concourse: 1, shop: 1, pitch: 2 },
    look: { seats: 'primary', mow: 'stripes', roof: 'white' },
    works: [],
    closed: {},
    attendance: 0.85,
    condition: 1,
    sponsors: (CAREER.sponsors.brands as string[]).slice(0, 6),
  };
}

export function createTitleScene(
  slot: HTMLElement,
  tier: QualityTier,
  ground: StadiumSnapshot | null,
  onLost: () => void,
): TitleSceneHandle {
  const view = createStadiumView(slot, { tier, ambient: true, onPick: () => {}, onLost });
  view.update(ground ?? defaultGround());
  const backdrop = slot.parentElement;
  // Let the first frame draw, then fade the 3D in over the still picture.
  const fade = requestAnimationFrame(() => requestAnimationFrame(() => backdrop?.classList.add('live')));
  const onVisibility = (): void => (document.hidden ? view.pause() : view.resume());
  document.addEventListener('visibilitychange', onVisibility);
  return {
    tier,
    update(next) {
      view.update(next ?? defaultGround());
    },
    dispose() {
      cancelAnimationFrame(fade);
      document.removeEventListener('visibilitychange', onVisibility);
      view.dispose();
    },
  };
}

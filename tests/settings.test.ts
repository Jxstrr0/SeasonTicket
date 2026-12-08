/**
 * Settings: the device settings sit on their own screen from the title, and the in-career menu
 * shows the same folds. Since 1.6.0.0 both follow the shared Longlight layout: a Saves card on
 * top, then folds Sound, Display, Game, Help and about, one open at a time.
 */
import { describe, expect, it } from 'vitest';
import './helpers/quickCareer';
import { createCareer } from '../src/sim/career';
import { initialUi } from '../src/ui/career/state';
import { renderCareerTitle } from '../src/ui/views/career/title';
import { renderSettings, type SavesView } from '../src/ui/views/career/settings';
import { PLAIN_SAVES, renderHub } from '../src/ui/views/career/hub';

const NO_CAREER: SavesView = { ...PLAIN_SAVES, phone: null };
const SOUND_HOOKS = ['data-change="mix-on"', 'data-change="mix-level"', 'data-change="radio-on"'];
const DISPLAY_HOOKS = ['data-action="set-quality"', 'data-change="show-fps"'];
const TIP_HOOKS = ['data-change="tips-on"', 'data-action="tips-reset"'];
const order = (html: string, parts: string[]): number[] => parts.map((p) => html.indexOf(p));

describe('settings', () => {
  it('puts Saves, Settings and Help on the title screen, in the order every Longlight game shares', () => {
    const ui = initialUi();
    const at = order(renderCareerTitle(ui.title, 1), ['data-action="title-saves"', 'data-action="settings"', 'data-action="help"']);
    expect(at[0]).toBeGreaterThan(-1);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]);
  });

  it('opens on the Saves card, then the folds in the shared order, all closed', () => {
    const html = renderSettings({ ...initialUi(), screen: 'settings' }, PLAIN_SAVES);
    expect(html).toContain('<h1>Settings</h1>');
    expect(html).toContain('data-action="back"');
    const at = order(html, ['class="card msaves"', 'data-fold="sound"', 'data-fold="display"', 'data-fold="game"', 'data-fold="help"', 'longlight.games/support.html']);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]);
    expect(html).toContain('Only on this phone');
    for (const hook of [...SOUND_HOOKS, ...DISPLAY_HOOKS, ...TIP_HOOKS]) expect(html).not.toContain(hook);
    expect(html).not.toContain('set-mode');
  });

  it('shows one fold at a time, with the choices marked', () => {
    const base = { ...initialUi(), screen: 'settings' as const, quality: 'low' as const, showFps: true, tipsOn: false };
    const display = renderSettings({ ...base, fold: 'display' }, PLAIN_SAVES);
    for (const hook of DISPLAY_HOOKS) expect(display).toContain(hook);
    for (const hook of SOUND_HOOKS) expect(display).not.toContain(hook);
    expect(display).toMatch(/class="seg on"[^>]*data-quality="low"/);
    expect(display).toContain('data-change="show-fps" checked');
    const game = renderSettings({ ...base, fold: 'game' }, PLAIN_SAVES);
    for (const hook of TIP_HOOKS) expect(game).toContain(hook);
    expect(game).not.toContain('data-change="tips-on" checked');
    const sound = renderSettings({ ...base, fold: 'sound' }, PLAIN_SAVES);
    for (const hook of SOUND_HOOKS) expect(sound).toContain(hook);
  });

  it('counts the places a career is kept, and has no rows without a career', () => {
    const safe = renderSettings(initialUi(), { ...PLAIN_SAVES, places: 3, codeOk: true, cloudOk: true });
    expect(safe).toContain('Safe in 3 places');
    expect(safe).toContain('data-action="save-code" data-part="cloud"');
    const none = renderSettings(initialUi(), NO_CAREER);
    expect(none).not.toContain('data-action="save-code"');
  });

  it('keeps career options in the menu, inside the Game fold', () => {
    const career = createCareer({ seed: 3, teamId: 'crowncaster-city', tier: 'easy', homegrownRule: false });
    const closed = renderHub(career, { ...initialUi(), screen: 'hub', menuOpen: true });
    expect(closed).toContain('data-action="to-title"');
    expect(closed).toContain('class="card msaves"');
    expect(closed).not.toContain('data-action="set-pace"');
    const game = renderHub(career, { ...initialUi(), screen: 'hub', menuOpen: true, fold: 'game' });
    for (const hook of ['data-action="set-mode"', 'data-action="set-pace"', 'data-change="auto-lineup"', ...TIP_HOOKS]) expect(game).toContain(hook);
    const sound = renderHub(career, { ...initialUi(), screen: 'hub', menuOpen: true, fold: 'sound' });
    for (const hook of SOUND_HOOKS) expect(sound).toContain(hook);
  });
});

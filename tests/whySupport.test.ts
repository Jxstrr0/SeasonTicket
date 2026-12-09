/**
 * The why-support lines (1.8.0.0): quiet, one link to the studio's tip page each, never shown to a
 * Longlight Supporter, and the win line on one win a visit.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const URL = 'https://longlight.games/support.html';

async function load(supporter: boolean) {
  vi.resetModules();
  const store: Record<string, string> = supporter ? { 'seasonticket.supporter': JSON.stringify({ yes: true, at: Date.now() }) } : {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => void (store[k] = v),
    removeItem: (k: string) => void delete store[k],
  });
  return import('../src/ui/career/whySupport');
}

afterEach(() => vi.unstubAllGlobals());

describe('why-support lines', () => {
  it('shows each line as one link to the tip page', async () => {
    const { whyHtml } = await load(false);
    expect(whyHtml('title')).toContain('One person makes these out on the prairies.');
    expect(whyHtml('title')).toContain('<u>Supporters keep the floodlights on</u>');
    expect(whyHtml('menu', 'Support Longlight')).toContain('Supporters pay for the next update');
    expect(whyHtml('win')).toContain('<u>chip in for the next one</u>');
    for (const w of ['title', 'menu', 'win'] as const) {
      expect(whyHtml(w)).toContain(`href="${URL}"`);
      expect(whyHtml(w)).toContain('target="_blank" rel="noopener"');
    }
  });

  it('puts the win line on one win a visit, and keeps it on that card', async () => {
    const { winLineFor } = await load(false);
    expect(winLineFor('m1', false)).toBe(false);
    expect(winLineFor('m2', true)).toBe(true);
    expect(winLineFor('m2', true)).toBe(true);
    expect(winLineFor('m3', true)).toBe(false);
  });

  it('shows a Supporter nothing but the plain link it stands in for', async () => {
    const { whyHtml, winLineFor } = await load(true);
    expect(whyHtml('title')).toBe('');
    expect(whyHtml('win')).toBe('');
    expect(whyHtml('menu', 'Support Longlight')).toContain('>Support Longlight</a>');
    expect(whyHtml('menu', 'Support Longlight')).not.toContain('Enjoying');
    expect(winLineFor('m2', true)).toBe(false);
  });
});

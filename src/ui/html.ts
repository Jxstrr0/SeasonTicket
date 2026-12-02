/**
 * Tiny helpers for building HTML strings safely. Every piece of text that
 * comes from data goes through esc(), every number from the career through
 * num(), every colour through safeColor() and every class name through cls(),
 * so nothing in a save (a club name, a score, a colour, a message kind) can
 * ever inject markup, even from a hand-edited save code.
 */

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (ch) => ENTITIES[ch] ?? ch);
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** A hex colour from data, or the fallback when it is not one. */
export function safeColor(value: string | undefined, fallback = 'var(--muted)'): string {
  return value && HEX_COLOR.test(value) ? value : fallback;
}

/**
 * A number from the career, as text. A save code can be hand-edited, so a field
 * the types call a number may hold anything: whatever isn't a real number shows
 * as 0 instead of reaching the page.
 */
export function num(value: number): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '0';
}

/**
 * Joins class names, skipping falsy ones. A class name may carry a word from the
 * save (a message kind, a post's tone), so anything but letters, digits, `-` and
 * `_` is dropped: a class can never close its attribute.
 */
export function cls(...names: (string | false | null | undefined)[]): string {
  return names
    .filter(Boolean)
    .map((name) => String(name).replace(/[^\w\s-]/g, ''))
    .join(' ')
    .trim();
}

/** Renders a list of items and joins the HTML. */
export function each<T>(items: readonly T[], render: (item: T, index: number) => string): string {
  return items.map(render).join('');
}

/** Deadline day (Stage 6.6): the war room screen and its card on Home. */
import { deadlineView, money, openDeadline, scoutedRange, squadOf, squadRole, wageDemand, type Career, type DeadlineCallView, type DeadlineKind, type DeadlineView } from '../../../sim/career';
import { positionLabel } from '../../../sim/data';
import { cls, each, esc, num } from '../../html';
import type { UiState } from '../../career/state';
import { renderFlash } from './hub';
import { range } from './market';
import { confirmButton } from './parts';
import { ROLE_TEXT } from './squad';

const KIND_LABELS: Record<DeadlineKind, string> = {
  lateBid: 'Bid',
  panicSale: 'Selling',
  freeAgent: 'Agent',
  hijack: 'Hijack',
  flavour: 'Call',
};

const STATUS_LABELS: Record<DeadlineCallView['status'], string> = {
  open: '',
  accepted: 'Done',
  declined: 'Over',
  lapsed: 'Missed',
};

function windowName(v: DeadlineView): string {
  return v.key.endsWith('-pre') ? 'Pre-season window' : 'Mid-season window';
}

function leftText(v: DeadlineView): string {
  if (v.closed) return 'The window has shut.';
  return `${num(v.hoursLeft)} hour${v.hoursLeft === 1 ? '' : 's'} until the window shuts at ${num(v.endHour)}:00.`;
}

/**
 * Who the call is about, so a name you have never met can be answered from here: his place, age and
 * rating, then his part in your team and what he is worth, or (someone you could sign) the best you
 * have there now and what he wants to be paid.
 */
function renderWho(career: Career, c: DeadlineCallView): string {
  const p = c.playerId ? career.season.league.players[c.playerId] : undefined;
  if (!p) return '';
  const facts = [positionLabel(p.position), `Age ${num(p.age)}`, `Overall ${range(scoutedRange(career, p).overall)}`];
  if (p.teamId === career.userTeamId) {
    facts.push(ROLE_TEXT[squadRole(career, p)], `Worth ${money(p.value)}`);
  } else {
    const same = squadOf(career, career.userTeamId).filter((x) => x.position === p.position);
    facts.push(same.length ? `Your best ${p.position} is ${num(Math.max(...same.map((x) => x.overall)))}` : `You have no ${p.position}`);
    const wage = money(wageDemand(career, p, career.userTeamId));
    // Some callers name his wage themselves.
    if (!c.text.includes(wage)) facts.push(`Wants ${wage}/yr`);
  }
  return `<p class="small war-who">${esc(facts.join(' · '))}</p>`;
}

function renderCall(career: Career, c: DeadlineCallView): string {
  const open = c.status === 'open';
  const hurry = open && c.hoursLeft <= 1;
  return `<section class="${cls('card', 'war-call', `war-${c.kind}`, !open && 'war-done')}" aria-label="${esc(c.title)}">
    <div class="war-call-top">
      <span class="${cls('pill', open ? 'pill-decision' : 'pill-muted')}">${esc(KIND_LABELS[c.kind])}</span>
      <span class="small muted">${esc(c.time)}</span>
      ${open ? `<span class="${cls('small', hurry ? 'war-hurry' : 'muted')}">${hurry ? 'Answer before the clock moves' : `${num(c.hoursLeft)} hours to answer`}</span>` : `<span class="small muted">${esc(STATUS_LABELS[c.status])}${c.byStaff ? ' · staff' : ''}</span>`}
    </div>
    <div class="card-title">${esc(c.title)}</div>
    ${open ? `${renderWho(career, c)}<p>${esc(c.text)}</p>` : ''}
    ${c.result ? `<p class="${cls('small', !open && 'muted')}">${esc(c.result)}</p>` : ''}
    ${open ? `<div class="war-choices">${each(c.choices, (ch) => `<button type="button" class="${cls(ch.id !== 'yes' && 'btn-secondary')}" data-action="deadline-call" data-id="${esc(c.id)}" data-choice="${esc(ch.id)}">${esc(ch.label)}</button>`)}</div>` : ''}
  </section>`;
}

function renderBoard(v: DeadlineView): string {
  const b = v.board;
  const list = (items: string[]) => (items.length ? `<ul class="war-list">${each(items, (x) => `<li>${esc(x)}</li>`)}</ul>` : '<p class="small muted">None yet.</p>');
  return `<aside class="card war-board" aria-label="Whiteboard">
    <div class="card-title">Whiteboard</div>
    <dl class="facts">
      <div><dt>Cash</dt><dd class="${cls(b.cash < 0 && 'negative')}">${esc(money(b.cash))}</dd></div>
      ${b.maxFee < b.cash ? `<div><dt>Most you can pay</dt><dd>${esc(money(b.maxFee))}</dd></div>` : ''}
      <div><dt>Wage room</dt><dd class="${cls(b.wageRoom < 0 && 'negative')}">${esc(b.wageRoom < 0 ? `${money(-b.wageRoom)} over the cap` : money(b.wageRoom))}</dd></div>
      <div><dt>Squad</dt><dd>${num(b.squad)} of ${num(b.maxSquad)}</dd></div>
    </dl>
    <div class="war-board-cols">
      <div><div class="small muted">In</div>${list(b.ins)}</div>
      <div><div class="small muted">Out</div>${list(b.outs)}</div>
    </div>
    ${b.targets.length ? `<div class="small muted">On offer</div><ul class="war-list">${each(b.targets, (t) => `<li>${esc(t.name)} <span class="muted">${esc(t.pos)} · ${esc(t.club)} · ${t.fee > 0 ? esc(money(t.fee)) : 'free'}</span></li>`)}</ul>` : ''}
  </aside>`;
}

/** The war room: the clock and its buttons, the calls, the whiteboard and the day so far. */
export function renderDeadline(career: Career, ui: UiState): string {
  const v = deadlineView(career);
  if (!v) {
    return `<main class="shell war-room"><section class="card"><p>There is no deadline day on right now.</p>
      <div class="row-actions"><button type="button" data-action="to-hub">Back</button></div></section></main>`;
  }
  const open = v.calls.filter((c) => c.status === 'open');
  const done = v.calls.filter((c) => c.status !== 'open');
  return `<main class="shell war-room">
    <section class="card war-head">
      <div class="war-clock-box">
        <div class="card-title">Deadline day · ${esc(windowName(v))}</div>
        <div class="war-clock" aria-label="Time">${esc(v.time)}</div>
        <div class="small muted">${esc(leftText(v))}</div>
      </div>
      <div class="war-actions">
        ${v.closed ? '' : v.hoursLeft === 1 ? confirmButton(ui, 'deadline-hour', v.key, 'Shut the window', 'btn-primary') : '<button type="button" data-action="deadline-hour">Next hour</button>'}
        ${v.closed ? '' : confirmButton(ui, 'deadline-staff', v.key, 'Leave it to the staff')}
        <button type="button" class="btn-secondary" data-action="to-hub">${v.closed ? 'Back to the office' : 'Step out'}</button>
      </div>
    </section>
    ${renderFlash(ui)}
    <div class="war-grid">
      <div class="war-calls">
        ${open.length ? each(open, (c) => renderCall(career, c)) : `<section class="card"><p class="muted">${v.closed ? 'The phones have stopped.' : 'No calls on hold. Move the clock on.'}</p></section>`}
        ${done.length ? `<details class="war-earlier"${open.length ? '' : ' open'}><summary>Earlier calls (${done.length})</summary>${each(done, (c) => renderCall(career, c))}</details>` : ''}
      </div>
      ${renderBoard(v)}
    </div>
  </main>`;
}

/** Home: the war room is open. */
export function renderDeadlineCard(career: Career): string {
  if (!openDeadline(career)) return '';
  const v = deadlineView(career)!;
  const waiting = v.calls.filter((c) => c.status === 'open').length;
  return `<section class="card war-card">
    <div class="card-title">Deadline day · ${esc(v.time)}</div>
    <p>${waiting ? `${waiting} call${waiting === 1 ? '' : 's'} on hold.` : 'The phones are quiet for now.'} The window shuts at ${num(v.endHour)}:00. Calls you leave go to the staff when the week is played.</p>
    <div class="row-actions"><button type="button" data-action="war-room">Enter the war room</button></div>
  </section>`;
}

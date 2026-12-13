// Stream Pacer — markup. Pure: takes a model and a localize function, returns
// HTML strings. Every value that came from a person (a name, a GM's peril text)
// is escaped here and nowhere else, because the band, the HUD and the preview
// all print what this returns.

import { escapeHTML as esc, hex6 } from '../../core/util.mjs';
import { TIMING, LIGHT, STATUS, CALL, MOOD, COUNTDOWN_PRESETS, NOTE_MAX_LENGTH } from './const.js';
import { clockText } from './model.js';

/** Resolve a text ref from the model: { k, d } through `L`, { raw } as-is. */
export function text(ref, L) {
  if (!ref) return '';
  if (typeof ref === 'string') return ref;
  if ('raw' in ref) return String(ref.raw ?? '');
  return L(ref.k, ref.d);
}

const color = (c) => hex6(typeof c === 'string' ? c.slice(0, 7) : '', '#8e91a0');
const attr = (name, v) => (v === undefined || v === null || v === false ? '' : ` ${name}="${esc(v)}"`);

/** The running text: phrases repeated until one copy fills the plate, then doubled for a seamless loop. */
export function tickerHTML(phrases) {
  const list = phrases.map((p) => p.trim()).filter(Boolean);
  if (!list.length) return '';
  const copy = [];
  let chars = 0;
  for (let i = 0; chars < TIMING.tickerFill || copy.length < list.length; i++) {
    const p = list[i % list.length];
    copy.push(p);
    chars += p.length + 4;
    if (i > 64) break;
  }
  const one = copy.map((p) => `<span class="sp-tick">${esc(p)}</span><i class="sp-tick-sep" aria-hidden="true"></i>`).join('');
  const dur = Math.max(TIMING.tickerMin, chars * TIMING.tickerPerChar);
  return `<div class="sp-ticker" style="--sp-ticker-dur:${dur}ms" aria-hidden="true">`
    + `<div class="sp-ticker-track"><div class="sp-ticker-copy">${one}</div><div class="sp-ticker-copy">${one}</div></div></div>`;
}

function faceHTML(p, L, size = '') {
  const state = L(`STREAM_PACER.State.${p.state}`);
  return `<li class="sp-face sp-state-${esc(p.state)}${size}" style="--sp-face:${color(p.color)}" title="${esc(p.name)} · ${esc(state)}">`
    + `<span class="sp-face-mark">${esc(p.initial)}</span></li>`;
}

function buttonHTML(a, L) {
  const label = L(a.k, a.d);
  const cls = ['sp-btn', `sp-btn-${a.style ?? 'ghost'}`];
  if (a.pressed) cls.push('is-pressed');
  if (a.light) cls.push(`sp-lamp-${a.light}`);
  return `<button type="button" class="${cls.join(' ')}" data-sp-action="${esc(a.id)}"`
    + attr('data-user', a.user) + attr('data-light', a.light) + attr('data-value', a.value) + attr('data-status', a.status)
    + attr('aria-pressed', a.pressed === undefined ? undefined : String(!!a.pressed))
    + ` title="${esc(label)}">`
    + (a.style === 'lamp' ? '<span class="sp-lamp-dot" aria-hidden="true"></span>' : `<i class="${esc(a.icon)}" aria-hidden="true"></i>`)
    + `<span class="sp-btn-label">${esc(label)}</span></button>`;
}

/** The rim measures server time. The glyph inside stays legible during the
 * opening turn. A non-clock lane has only the two sight marks. */
function laneDial(lane) {
  const clock = lane.clock;
  const rim = clock && clock.ends > clock.at
    ? `<circle r="19" pathLength="1" stroke-width="3" stroke="currentColor" stroke-dasharray="1" transform="rotate(-90)" data-sp-dial data-at="${esc(clock.at)}" data-ends="${esc(clock.ends)}"/>`
    : '<path d="M-18-6Q-14-18-2-19M18 6Q14 18 2 19" stroke="currentColor" stroke-width="2"/>';
  return `<span class="sp-dial" aria-hidden="true"><svg viewBox="-28 -28 56 56" fill="none" focusable="false">`
    + '<circle r="19" stroke="currentColor" stroke-opacity=".24" stroke-width="3"/>'
    + `${rim}<g class="sp-engraving" stroke="currentColor">`
    + '<circle r="23" pathLength="120" stroke-dasharray=".7 4.3" stroke-width="3"/>'
    + '<path d="M-25-3A25 25 0 0 1-11-22M25 3A25 25 0 0 1 11 22" stroke-width="2"/>'
    + '<path d="M-4 -24 0 -28 4 -24 0 -20ZM-4 24 0 28 4 24 0 20Z" fill="currentColor"/></g>'
    + `</svg><i class="${esc(lane.icon)}"></i></span>`;
}

/** The inside of one lane. Its root element is the band renderer's. */
export function laneInnerHTML(lane, L, now = 0) {
  const label = text(lane.label, L);
  const title = text(lane.title, L);
  const phrases = [title, ...lane.ticker.map((t) => text(t, L))];
  const clock = lane.clock
    ? `<div class="sp-lane-clock" data-sp-clock data-ends="${esc(lane.clock.ends)}">${esc(clockText(Math.ceil((lane.clock.ends - now) / 1000)))}</div>`
    : '';
  const count = lane.count ? `<div class="sp-lane-count">${esc(text(lane.count, L))}</div>` : '';
  const people = lane.people.length
    ? `<ul class="sp-people">${lane.people.slice(0, 8).map((p) => faceHTML(p, L)).join('')}${lane.people.length > 8 ? `<li class="sp-face sp-face-more">+${lane.people.length - 8}</li>` : ''}</ul>`
    : '';
  const actions = lane.actions.length ? `<div class="sp-lane-actions">${lane.actions.map((a) => buttonHTML(a, L)).join('')}</div>` : '';
  const progress = lane.clock && lane.clock.ends > lane.clock.at
    ? `<div class="sp-lane-progress" aria-hidden="true"><i data-sp-progress style="--sp-total:${lane.clock.ends - lane.clock.at}ms"></i></div>`
    : '';
  // The lead's still headline, shown in place of the running text when this
  // lane leads (the stylesheet picks one): the title, a subline (the count, or
  // the first phrase) and, on a countdown, the clock itself. The lead hides the
  // side's clock and count, so these stay readable; only the title is hidden,
  // since the screen-reader span above already says it.
  const sub = lane.count
    ? `<small class="sp-lane-head-sub is-count">${esc(text(lane.count, L))}</small>`
    : (lane.ticker[0] ? `<small class="sp-lane-head-sub">${esc(text(lane.ticker[0], L))}</small>` : '');
  const headClock = lane.clock
    ? `<span class="sp-lane-head-clock" data-sp-clock data-ends="${esc(lane.clock.ends)}">${esc(clockText(Math.ceil((lane.clock.ends - now) / 1000)))}</span>`
    : '';
  const headline = lane.kind === 'note'
    ? noteHeadlineHTML(lane, title, L)
    : `<span class="sp-lane-headline${lane.clock ? ' has-clock' : ''}">${headClock}`
      + `<span class="sp-lane-head-text"><b class="sp-lane-head-title" aria-hidden="true">${esc(title)}</b>${sub}</span></span>`;
  return `<div class="sp-lane-plate">`
    + `<div class="sp-lane-tag">${laneDial(lane)}<span class="sp-lane-label">${esc(label)}</span></div>`
    + `<div class="sp-lane-body"><span class="sp-sr">${esc(title)}</span>${headline}${tickerHTML(phrases)}</div>`
    + `<div class="sp-lane-side">${clock}${count}${people}</div>`
    + actions
    + '<i class="sp-lane-seam" aria-hidden="true"></i><i class="sp-lane-sweep" aria-hidden="true"></i>'
    + `</div>${progress}`;
}

/**
 * A backstage note's still headline. The title is the GM's own sentence, which
 * can run to NOTE_MAX_LENGTH characters, so it wraps (two lines, three for the
 * longest) instead of being cut to one, and steps its size down by length so a
 * short cue still reads at display size. Under it, the off-stream mark (the
 * eye-slash every note surface carries) and, for the GM, how many have seen it.
 * The count goes first: it is the one part of that line that changes, and the
 * phrase after it may be cut short beside a long row of faces.
 */
function noteHeadlineHTML(lane, title, L) {
  const n = Array.from(title).length;
  const size = (n > 120 ? ' is-long' : n > 56 ? ' is-mid' : '') + (lane.reader ? ' is-reader' : '');
  const meta = lane.ticker[0] ? `<span class="sp-note-meta-text">${esc(text(lane.ticker[0], L))}</span>` : '';
  const count = lane.count ? `<span class="sp-note-meta-count">${esc(text(lane.count, L))}</span>` : '';
  return `<span class="sp-lane-headline sp-note-headline">`
    + `<span class="sp-lane-head-text"><b class="sp-lane-head-title sp-note-text${size}" aria-hidden="true" title="${esc(title)}">${esc(title)}</b>`
    + `<small class="sp-lane-head-sub sp-note-meta">${icon('fa-solid fa-eye-slash')}${count}${meta}</small></span></span>`;
}

/** Class list for a lane's root: tone and state live here so a retone is one class swap. */
export function laneClass(lane) {
  return ['sp-lane', `sp-tone-${lane.tone}`, `sp-kind-${lane.kind}`,
    lane.call ? `sp-call-${lane.call}` : '', lane.urgent ? 'is-urgent' : '', lane.calm ? 'is-calm' : '']
    .filter(Boolean).join(' ');
}

/** What a lane would draw, minus the clock, for change detection. */
export function laneSignature(lane, L) {
  return JSON.stringify([laneClass(lane), laneInnerHTML({ ...lane, clock: lane.clock ? { ...lane.clock } : null }, L, lane.clock?.at ?? 0)]);
}

/* ── HUD ────────────────────────────────────────────────────────────────── */

const icon = (cls) => `<i class="${cls}" aria-hidden="true"></i>`;

function hudButton({ action, label, iconCls, pressed = false, extra = '', cls = '' }, L) {
  const t = L(label);
  return `<button type="button" class="sp-hud-btn ${cls}${pressed ? ' is-pressed' : ''}" data-sp-action="${action}"${extra}`
    + `${pressed ? ' aria-pressed="true"' : ''} title="${esc(t)}">${icon(iconCls)}<span>${esc(t)}</span></button>`;
}

/** An icon-only toggle: the label lives in the tooltip and the accessible name. */
function iconToggle({ action, label, iconCls, pressed }, L) {
  const t = L(label);
  return `<button type="button" class="sp-hud-icon${pressed ? ' is-on' : ''}" data-sp-action="${action}" aria-pressed="${!!pressed}" title="${esc(t)}" aria-label="${esc(t)}">${icon(iconCls)}</button>`;
}

// Each command opens its own set of controls. Only the handle and the
// command keys take space on the board while the GM is watching play.
function commands(vm, L) {
  const trigger = (key, label, glyph, active, count = '') => {
    const title = esc(L('STREAM_PACER.Hud.' + label));
    return `<button type="button" class="sp-command${active ? ' is-active' : ''}" data-sp-drawer="${key}"`
      + ` aria-expanded="${key === vm.drawer}" aria-controls="sp-drawer-${key}" title="${title}">`
      + icon('fa-solid ' + glyph) + `<span>${title}</span>${count ? `<b>${count}</b>` : ''}</button>`;
  };
  return trigger('calls', 'Calls', 'fa-stopwatch', !!vm.call)
    + trigger('table', 'Table', vm.hands ? 'fa-hand' : 'fa-users', vm.hands > 0, vm.hands)
    + trigger('room', 'Room', 'fa-fire', !!vm.mood || vm.ask)
    + (vm.showNote ? trigger('note', 'Note', 'fa-comment-dots', !!vm.note || vm.draft) : '');
}

function headerHTML(vm, L, chip) {
  const desktop = vm.gm || vm.desktop === 'unsupported' ? ''
    : iconToggle({
      action: 'desktop',
      label: vm.desktop === 'on' ? 'STREAM_PACER.Hud.DesktopOn' : vm.desktop === 'blocked' ? 'STREAM_PACER.Hud.DesktopBlocked' : 'STREAM_PACER.Hud.DesktopOff',
      iconCls: vm.desktop === 'on' ? 'fa-solid fa-bell' : 'fa-regular fa-bell-slash',
      pressed: vm.desktop === 'on'
    }, L);
  const toggle = esc(L(vm.collapsed ? 'STREAM_PACER.Hud.Expand' : 'STREAM_PACER.Hud.Collapse'));
  const name = esc(L('STREAM_PACER.Hud.Title'));
  return `<header class="sp-hud-head" data-sp-drag title="${name}">`
    + '<svg class="sp-grip" aria-hidden="true" focusable="false" viewBox="0 0 22 32" fill="none" stroke="currentColor">'
    + '<path d="M5 8l6-6 6 6M5 24l6 6 6-6M2 14l9-9 9 9M2 18l9 9 9-9"/>'
    + '<path d="M11 8l2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill="currentColor"/></svg>'
    + (vm.collapsed ? `<span class="sp-hud-title">${name}</span>${chip}` : vm.gm ? commands(vm, L) : playerCommands(vm, L))
    + desktop
    + `<button type="button" class="sp-hud-icon" data-sp-action="collapse" aria-expanded="${!vm.collapsed}" aria-label="${toggle}" title="${toggle}">`
    + icon(vm.collapsed ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up') + `</button></header>`;
}

function rowHTML(r, L, vm) {
  const status = r.status === STATUS.HAND
    ? `<span class="sp-chip sp-chip-hand" title="${esc(L('STREAM_PACER.Status.hand'))}">${icon('fa-solid fa-hand')}${r.handPos || ''}</span>`
    : r.status === STATUS.HOLD
      ? `<span class="sp-chip sp-chip-hold" title="${esc(L('STREAM_PACER.Status.hold'))}">${icon('fa-solid fa-hourglass-half')}</span>`
      : '';
  const reach = r.reach
    ? `<span class="sp-reach sp-reach-${r.reach}" title="${esc(L(`STREAM_PACER.State.${r.reach}`))}">${icon(REACH_ICON[r.reach])}</span>`
    : `<span class="sp-presence sp-presence-${r.presence}" title="${esc(L(`STREAM_PACER.State.${r.presence}`))}"></span>`;
  const light = vm.showSafety && r.light
    ? `<span class="sp-light sp-light-${r.light}" title="${esc(L(`STREAM_PACER.Light.${r.light}`))}"></span>`
    : '';
  const marks = r.pips
    ? r.pips.map((on) => `<i class="sp-pip${on ? ' is-on' : ''}"></i>`).join('')
    : `<span class="sp-marks-n">${r.marks}</span>`;
  const handBtn = r.status === STATUS.HAND
    ? `<button type="button" class="sp-hud-icon sp-row-callon" data-sp-action="call-on" data-user="${esc(r.id)}" title="${esc(L('STREAM_PACER.Action.CallOn', { name: r.name }))}">${icon('fa-solid fa-microphone')}</button>`
    : '';
  return `<li class="sp-row${r.active ? '' : ' is-offline'}${r.quiet ? ' is-quiet' : ''}" data-user="${esc(r.id)}">`
    + `<span class="sp-face sp-face-row" style="--sp-face:${color(r.color)}"><span class="sp-face-mark">${esc(r.initial)}</span></span>`
    + `<span class="sp-row-name" title="${esc(r.name)}"><span>${esc(r.name)}</span>${r.quiet ? `<em class="sp-quiet-tag">${esc(L('STREAM_PACER.Hud.Quiet'))}</em>` : ''}</span>`
    + status + light + reach
    + `<button type="button" class="sp-marks" data-sp-action="mark" data-user="${esc(r.id)}" title="${esc(L('STREAM_PACER.Hud.MarkHint', { n: r.marks }))}">${marks}</button>`
    + `<span class="sp-row-tools">${handBtn}`
    + (vm.showNote
      ? `<button type="button" class="sp-hud-icon sp-row-note" data-sp-action="focus-note" data-user="${esc(r.id)}" title="${esc(L('STREAM_PACER.Action.NoteOne', { name: r.name }))}"${r.active && !r.noteExempt ? '' : ' disabled'}>${icon('fa-solid fa-comment-dots')}</button>`
      : '')
    + `<button type="button" class="sp-hud-icon" data-sp-action="nudge" data-user="${esc(r.id)}" title="${esc(L('STREAM_PACER.Action.Nudge', { name: r.name }))}"${r.active ? '' : ' disabled'}>${icon('fa-solid fa-hand-back-fist')}</button>`
    + `<button type="button" class="sp-hud-icon" data-sp-action="wrap-one" data-user="${esc(r.id)}" title="${esc(L('STREAM_PACER.Action.WrapOne', { name: r.name }))}"${r.active ? '' : ' disabled'}>${icon('fa-solid fa-flag-checkered')}</button>`
    + `</span></li>`;
}

const REACH_ICON = {
  offline: 'fa-solid fa-plug-circle-xmark', away: 'fa-solid fa-eye-slash', idle: 'fa-solid fa-moon',
  here: 'fa-regular fa-eye', seen: 'fa-solid fa-eye', ack: 'fa-solid fa-circle-check'
};

function gmBody(vm, L) {
  const call = vm.call?.kind;
  const mood = vm.mood?.kind;
  const presets = COUNTDOWN_PRESETS.map((sec) =>
    `<button type="button" class="sp-seg" data-sp-action="countdown" data-seconds="${sec}" title="${esc(L('STREAM_PACER.Hud.CountdownFor', { m: sec / 60 }))}">${sec / 60}m</button>`).join('');
  // A running call can be ended from either the drawer or the call itself.
  const end = call
    ? `<button type="button" class="sp-hud-icon sp-hud-end" data-sp-action="end-call" title="${esc(L('STREAM_PACER.Action.EndCall'))}" aria-label="${esc(L('STREAM_PACER.Action.EndCall'))}">${icon('fa-solid fa-xmark')}</button>`
    : '';
  const calls = `<div class="sp-hud-sec sp-hud-calls" role="group" aria-label="${esc(L('STREAM_PACER.Hud.Calls'))}"><div class="sp-hud-grid${call ? ' has-end' : ''}">`
    + `<div class="sp-hud-btn sp-hud-split sp-tone-amber${call === CALL.COUNTDOWN ? ' is-pressed' : ''}">${icon('fa-solid fa-stopwatch')}<span>${esc(L('STREAM_PACER.Hud.Countdown'))}</span><span class="sp-segs">${presets}</span></div>`
    + hudButton({ action: 'wrap', label: 'STREAM_PACER.Hud.Wrap', iconCls: 'fa-solid fa-flag-checkered', pressed: call === CALL.WRAP, cls: 'sp-tone-amber' }, L)
    + hudButton({ action: 'ready', label: 'STREAM_PACER.Hud.Ready', iconCls: 'fa-solid fa-circle-question', pressed: call === CALL.READY, cls: 'sp-tone-paper' }, L)
    + end
    + `</div></div>`;
  const room = `<div class="sp-hud-sec sp-hud-room" role="group" aria-label="${esc(L('STREAM_PACER.Hud.Room'))}"><div class="sp-hud-grid sp-hud-grid-2">`
    + hudButton({ action: 'campfire', label: 'STREAM_PACER.Hud.Campfire', iconCls: 'fa-solid fa-fire', pressed: mood === MOOD.CAMPFIRE, cls: 'sp-tone-ember' }, L)
    + hudButton({ action: 'peril', label: 'STREAM_PACER.Hud.Peril', iconCls: 'fa-solid fa-skull', pressed: mood === MOOD.PERIL, cls: 'sp-tone-red' }, L)
    + `</div></div>`;
  const note = vm.showNote ? noteComposerHTML(vm, L) : '';
  const table = vm.rows.length
    ? `<ul class="sp-rows">${vm.rows.map((r) => rowHTML(r, L, vm)).join('')}</ul>`
    : `<p class="sp-empty">${esc(L('STREAM_PACER.Hud.NoPlayers'))}</p>`;
  const tableSec = `<div class="sp-hud-sec sp-hud-table"><div class="sp-hud-label">${esc(L('STREAM_PACER.Hud.Table'))}`
    + `<span class="sp-hud-hint">${esc(L('STREAM_PACER.Hud.MarksLegend'))}</span></div>${table}</div>`;
  const safety = vm.showSafety ? hudButton({ action: vm.ask ? 'end-ask' : 'ask', label: vm.ask ? 'STREAM_PACER.Action.EndCheckIn' : 'STREAM_PACER.Hud.CheckIn', iconCls: 'fa-solid fa-hand-holding-heart', pressed: vm.ask, cls: 'sp-hud-small' }, L) : '';
  const foot = `<footer class="sp-hud-foot">`
    + hudButton({ action: 'lower-all', label: 'STREAM_PACER.Hud.ClearHands', iconCls: 'fa-solid fa-hand-point-down', cls: 'sp-hud-small' }, L)
    + hudButton({ action: 'reset-marks', label: 'STREAM_PACER.Hud.ResetMarks', iconCls: 'fa-solid fa-rotate-left', cls: 'sp-hud-small' }, L)
    + `</footer>`;
  const drawer = (key, body) => `<div class="sp-drawer" id="sp-drawer-${key}"${vm.drawer === key ? '' : ' hidden'}>${body}</div>`;
  return drawer('calls', calls) + drawer('room', room + safety) + drawer('table', tableSec + foot)
    + (vm.showNote ? drawer('note', note) : '');
}

/**
 * The backstage note composer: who it goes to, one line of text, Send. Drawn
 * only while this client has a note desk (`vm.showNote`); without one the HUD
 * carries no note markup at all. The selected targets are the HUD's own state
 * (`vm.noteTargets`, ids), never the model's: nothing is sent until Send, and
 * an empty selection is Everyone. Only players who are here and not
 * note-exempt get a pill, so a capture login can never be picked.
 */
function noteComposerHTML(vm, L) {
  const eligible = vm.rows.filter((r) => r.active && !r.noteExempt);
  const sel = new Set((vm.noteTargets ?? []).filter((id) => eligible.some((r) => r.id === id)));
  const offStream = L('STREAM_PACER.Band.NoteOffStream');
  const pill = (id, label, on, face = '') => `<button type="button" class="sp-note-pill${on ? ' is-on' : ''}" data-sp-note-target="${esc(id)}" aria-pressed="${on}"`
    + ` title="${esc(label)}">${face}<span>${esc(label)}</span></button>`;
  const pills = pill('all', L('STREAM_PACER.Hud.NoteAll'), !vm.needsAudience && sel.size === 0, icon('fa-solid fa-users'))
    + eligible.map((r) => pill(r.id, r.name, sel.has(r.id),
      `<span class="sp-note-pill-face" style="--sp-face:${color(r.color)}" aria-hidden="true">${esc(r.initial)}</span>`)).join('');
  const live = vm.note
    ? (() => {
      const to = vm.note.targets ? vm.rows.filter((r) => vm.note.targets.includes(r.id)).map((r) => r.name) : [];
      const who = to.length ? L('STREAM_PACER.Band.NoteTo', { names: to.join(', ') }) : L('STREAM_PACER.Hud.NoteLive');
      return `<div class="sp-note-live" title="${esc(vm.note.text)}">`
        + `<span class="sp-note-live-dot" aria-hidden="true"></span>`
        + `<span class="sp-note-live-body"><small>${esc(who)}</small><span class="sp-note-live-text">${esc(vm.note.text)}</span></span>`
        + `<button type="button" class="sp-note-clear" data-sp-action="clear-note" title="${esc(L('STREAM_PACER.Action.ClearNote'))}">`
        + `${icon('fa-solid fa-xmark')}<span>${esc(L('STREAM_PACER.Action.ClearNote'))}</span></button></div>`;
    })()
    : '';
  const send = L('STREAM_PACER.Action.SendNote');
  return `<div class="sp-hud-sec sp-hud-note sp-tone-cyan${vm.note ? ' is-live' : ''}" role="group" aria-label="${esc(L('STREAM_PACER.Hud.Note'))}">`
    + `<div class="sp-note-head"><span class="sp-note-title">${icon('fa-solid fa-comment-dots')}${esc(L('STREAM_PACER.Hud.Note'))}</span>`
    + `<span class="sp-note-off" title="${esc(offStream)}">${icon('fa-solid fa-eye-slash')}${esc(L('STREAM_PACER.Hud.NoteOffStream'))}</span></div>`
    + live
    + `<div class="sp-note-to" role="group" aria-label="${esc(L('STREAM_PACER.Hud.NoteAll'))}">${pills}</div>`
    + (vm.needsAudience ? `<span role="status">${esc(L('STREAM_PACER.Hud.NoteChoose'))}</span>` : '')
    + `<div class="sp-note-compose">`
    + `<input type="text" class="sp-note-input" data-sp-note-input maxlength="${NOTE_MAX_LENGTH}" autocomplete="off" spellcheck="true"`
    + ` placeholder="${esc(L('STREAM_PACER.Hud.NotePlaceholder'))}" aria-label="${esc(L('STREAM_PACER.Hud.Note'))}">`
    + `<span class="sp-note-count" data-sp-note-count aria-hidden="true"></span>`
    + `<button type="button" class="sp-note-send" data-sp-action="send-note"${vm.needsAudience ? ' disabled' : ''} title="${esc(`${send} · ${L('STREAM_PACER.Hud.NoteSendHint')}`)}">`
    + `${icon('fa-solid fa-paper-plane')}<span>${esc(send)}</span></button></div>`
    + `</div>`;
}

// The two status keys stay beside the drag handle. Safety answers have
// their own line so choosing a status can never displace Stop.
function playerCommands(vm, L) {
  return hudButton({ action: 'status', label: vm.status === STATUS.HAND ? 'STREAM_PACER.Action.Lower' : 'STREAM_PACER.Hud.RaiseHand', iconCls: 'fa-solid fa-hand', pressed: vm.status === STATUS.HAND, extra: ` data-status="${vm.status === STATUS.HAND ? STATUS.ENGAGED : STATUS.HAND}"`, cls: 'sp-tone-paper' }, L)
    + hudButton({ action: 'status', label: vm.status === STATUS.HOLD ? 'STREAM_PACER.Action.ImGood' : 'STREAM_PACER.Hud.NeedTime', iconCls: 'fa-solid fa-hourglass-half', pressed: vm.status === STATUS.HOLD, extra: ` data-status="${vm.status === STATUS.HOLD ? STATUS.ENGAGED : STATUS.HOLD}"`, cls: 'sp-tone-steel' }, L);
}

function playerBody(vm, L) {
  const privacy = `${L('STREAM_PACER.Hud.Safety')}: ${L('STREAM_PACER.Hud.SafetyPrivate')}`;
  const lamps = vm.showSafety
    ? `<div class="sp-hud-sec sp-hud-safety"><div class="sp-lamps" role="group" aria-label="${esc(privacy)}">${[LIGHT.GREEN, LIGHT.YELLOW, LIGHT.RED].map((l) => {
      const t = L(`STREAM_PACER.Light.${l}`);
      return `<button type="button" class="sp-lamp sp-lamp-${l}${vm.light === l ? ' is-pressed' : ''}" data-sp-action="light" data-light="${l}" aria-pressed="${vm.light === l}" title="${esc(t)}" aria-label="${esc(t)}">`
        + `<span class="sp-lamp-dot" aria-hidden="true"></span><span>${esc(t)}</span></button>`;
    }).join('')}</div>`
      + `<span class="sp-lamp-now">${esc(L('STREAM_PACER.Hud.SafetyPrivate'))}</span>`
      + `<i class="fa-solid fa-lock sp-lamp-lock" title="${esc(privacy)}" aria-hidden="true"></i></div>`
    : '';
  return lamps;
}

/** The whole HUD. */
export function hudHTML(vm, L) {
  let chip = '';
  if (vm.gm && vm.hands) chip = `<span class="sp-chip sp-chip-hand sp-head-chip">${icon('fa-solid fa-hand')}${vm.hands}</span>`;
  else if (!vm.gm && vm.status === STATUS.HAND) chip = `<span class="sp-chip sp-chip-hand sp-head-chip">${icon('fa-solid fa-hand')}${vm.handPos || ''}</span>`;
  else if (!vm.gm && vm.status === STATUS.HOLD) chip = `<span class="sp-chip sp-chip-hold sp-head-chip">${icon('fa-solid fa-hourglass-half')}</span>`;
  const content = vm.collapsed ? '' : vm.gm ? gmBody(vm, L) : playerBody(vm, L);
  const body = content ? `<div class="sp-hud-body"${vm.gm && !vm.drawer ? ' hidden' : ''}>${content}</div>` : '';
  return headerHTML(vm, L, chip) + body;
}

/* ── Dire Peril splash ──────────────────────────────────────────────────── */

/**
 * The full-screen stage. Every beat is a CSS keyframe laid out as a share of
 * the stage's length (`--sp-peril-stage`); letters carry their index as `--i`
 * so the cascade needs no script. Every word here can be the GM's, so all of
 * it is escaped.
 */
export function perilStageHTML({ dire, peril, tag, subtitle, runTop, runBottom }) {
  const letters = (w) => Array.from(String(w ?? ''));
  const line = (w, n) => `<div class="sp-pk-line sp-pk-line-${n}" style="--n:${letters(w).length}">`
    + letters(w).map((ch, i) => `<span class="sp-pk-l" style="--i:${i}">${esc(ch)}</span>`).join('') + `</div>`;
  const marquee = esc(`${dire} ${peril}`.trim());
  const row = `<div class="sp-pk-marquee-row">${`<span>${marquee}</span>`.repeat(4)}</div>`;
  // the centre montage: every character, spaces dropped, in order
  const flash = letters(`${dire}${peril}`).filter((ch) => ch !== ' ')
    .map((ch, i) => `<span class="sp-pk-pf" style="--i:${i}">${esc(ch)}</span>`).join('');
  const stream = (run, cls, rev) => `<div class="sp-pk-stream ${cls}" aria-hidden="true">`
    + `<div class="sp-pk-stream-track${rev ? ' sp-pk-stream-rev' : ''}"><span>${esc(run)}</span><span>${esc(run)}</span></div></div>`;
  return `<div class="sp-pk-vignette" aria-hidden="true"></div>`
    + `<div class="sp-pk-marquee" aria-hidden="true">${row}${row}${row}</div>`
    + `<div class="sp-pk-sweep" aria-hidden="true"></div>`
    + `<div class="sp-pk-shock" aria-hidden="true"></div>`
    + `<div class="sp-pk-preflash" aria-hidden="true">${flash}</div>`
    + `<div class="sp-pk-frame" aria-hidden="true">`
    + `<span class="sp-pk-corner sp-pk-tl"></span><span class="sp-pk-corner sp-pk-tr"></span>`
    + `<span class="sp-pk-corner sp-pk-bl"></span><span class="sp-pk-corner sp-pk-br"></span>`
    + `<span class="sp-pk-edge sp-pk-edge-t"></span><span class="sp-pk-edge sp-pk-edge-b"></span></div>`
    + stream(runTop, 'sp-pk-stream-t', false)
    + stream(runBottom, 'sp-pk-stream-b', true)
    + `<div class="sp-pk-reticle" aria-hidden="true"><span class="sp-pk-rh"></span><span class="sp-pk-rv"></span><span class="sp-pk-rd"></span></div>`
    + `<div class="sp-pk-stack">`
    + `<div class="sp-pk-tag">${esc(tag)}</div>`
    + line(dire, 1)
    + `<div class="sp-pk-rule"></div>`
    + line(peril, 2)
    + `<div class="sp-pk-sub">${esc(subtitle)}</div>`
    + `</div>`
    + `<div class="sp-pk-streak" aria-hidden="true"></div>`
    + `<div class="sp-pk-flash" aria-hidden="true"></div>`;
}

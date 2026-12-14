// The game console (clock, score, sleighs, coding desk, speed), the present information panel,
// the start and end cards, toasts, no-read markers in the 3D view and clicking in it.
import { ACHIEVEMENTS } from './achievements.js';
import * as THREE from 'three';
import { N, PITCH } from './layout.js';
import { canvas, camera, scene, drawing } from './scene.js';
import { elfHit, updateElf, hideElf } from './elf.js';
import { throwSnowball, updateSnow } from './snow.js';
import { jamHit, jamPoint, jamTarget, jamCatches, updateJam } from './jam.js';
import { canOpen, isOpened, openPresent, breakPresent as smashPresent, updateSurprises } from './surprise.js';
import { updateFx } from './fx.js';
import { settings } from './state.js';
import { allParcels } from './parcels.js';
import { isWaitingToMerge, onInfeed } from './infeed.js';
import { startShift, updateGame, gameState, dispatch, code, codingQueue, onGame, catchElf, hitJam, breakPresent } from './game.js';
import { REGIONS, routeAt, newSeed, noReadChance, SCORE, JAM_HITS } from './wave.js';
import { play, unlockAudio, isMuted, setMuted, isMusicOn, setMusicOn, startMusic, stopMusic } from './sfx.js';
import { player, setPlayer, fetchRanking, postScore } from './leaderboard.js';

/** @typedef {import('./parcels.js').Parcel} Parcel */
/** @typedef {import('./wave.js').Sleigh} Sleigh */
/** @type {Sleigh[]} */
const SLEIGHS = ['A', 'B'];

/**
 * The element with this id; throws if index.html has none, so a renamed id fails at start-up
 * @template {HTMLElement} [T=HTMLElement]
 * @param {string} id
 * @param {new () => T} [type] checked with instanceof, e.g. HTMLInputElement
 * @returns {T}
 */
function $(id, type) {
  const el = document.getElementById(id);
  if (!el || (type && !(el instanceof type))) throw new Error('index.html has no suitable #' + id);
  return /** @type {T} */ (el);
}
/** Same as $ but for an element inside root, found by its data-role @param {HTMLElement} root @param {string} role */
function role(root, role) {
  const el = root.querySelector(`[data-role="${role}"]`);
  if (!(el instanceof HTMLElement)) throw new Error(`#${root.id} has no [data-role="${role}"]`);
  return el;
}
/** @param {Parcel} p */
const pid = p => 'P-' + String(p.id).padStart(5, '0');
/** @type {Record<string, string>} */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** @param {unknown} s */
const esc = s => String(s).replace(/[&<>"]/g, c => ENTITIES[c]);
/** @param {Parcel} p */
const trayNo = p => p.carrier ? p.carrier.i + 1 : '?';

// The shift: a fresh one every time (same ingredients, different order), unless the address names
// a seed (?seed=24, for testing); ?go starts at once
const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed')) || newSeed();

// ---------- Toasts ----------
/** @param {string} msg @param {'good' | 'bad' | 'info'} [tone] */
function toast(msg, tone = 'info') {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + tone;
  el.textContent = msg;
  box.prepend(el);
  while (box.children.length > 3) box.lastElementChild?.remove();
  // Long enough to read: about 15 characters a second, 4 to 12 s. The clock stops while paused.
  toastList.push({ el, left: Math.min(12, Math.max(4, 2 + msg.length / 15)) });
}
/** @type {{ el: HTMLElement, left: number }[]} messages on screen and their seconds left */
let toastList = [];
/** @param {number} dt seconds of shift time (not counted while paused) */
function ageToasts(dt) {
  for (const t of toastList) {
    t.left -= dt;
    if (t.left <= 0) { const el = t.el; el.classList.add('out'); setTimeout(() => el.remove(), 400); }
  }
  toastList = toastList.filter(t => t.left > 0 && t.el.isConnected);
}

/** The streak that was just lost, and how long the HUD still shows it */
let brokenStreak = 0, brokenLeft = 0;

// ---------- Achievements earned (this browser only) ----------
/** @returns {string[]} */
function loadBadges() {
  try { const v = JSON.parse(localStorage.getItem('nps-badges') || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; }
  catch { return []; }
}
/** Stores the ids, without doubles, and returns them @param {string[]} ids */
function saveBadges(ids) {
  const all = ACHIEVEMENTS.map(a => a.id).filter(id => ids.includes(id));
  try { localStorage.setItem('nps-badges', JSON.stringify(all)); } catch { /* storage unavailable */ }
  return all;
}

// ---------- Best scores (this browser only) ----------
/** Your best score in this browser, or null @returns {number | null} */
function loadBest() {
  try {
    const v = JSON.parse(localStorage.getItem('nps-best') || 'null');
    if (v && typeof v.all === 'number' && Number.isFinite(v.all)) return v.all;
  } catch { /* none yet, or storage unavailable */ }
  return null;
}
/** Records a score; returns the best before it @param {number} pts */
function saveBest(pts) {
  const before = loadBest();
  try { localStorage.setItem('nps-best', JSON.stringify({ all: Math.max(before ?? -Infinity, pts) })); } catch { /* ignore */ }
  return before;
}

// ---------- Console ----------
/** @param {number} v m/s */
function setSpeed(v) {
  v = Math.round(Math.min(4.5, Math.max(0.6, v)) * 10) / 10;
  settings.speed = v;
  $('speed', HTMLInputElement).value = String(v);
  $('speedOut').textContent = v.toFixed(1) + ' m/s';
  const perH = Math.round(v / PITCH * 3600);
  $('capOut').textContent = perH.toLocaleString('en-US') + ' trays/h · ' + N + ' trays · no-read risk ' + Math.round(noReadChance(v) * 100) + '%';
}

/** @type {Partial<Record<Sleigh, { root: HTMLElement, name: HTMLElement, pill: HTMLElement, route: HTMLElement, slots: HTMLElement, express: HTMLElement, circling: HTMLElement, goText: HTMLElement, go: HTMLButtonElement }>>} */
const sleighEls = {};
/** Engineer view: the panel with the stations' readings; toggled with E or the 🔧 button */
let toggleEngineer = () => {};
const engineerOn = () => document.body.classList.contains('engineer');
/** @type {Parcel | null} the no-read on the coding desk */
let deskParcel = null;

/** @param {Sleigh} key */
function doDispatch(key) {
  if (dispatch(key)) refreshUI();
}
/** @param {Sleigh} key */
function doCode(key) {
  const p = deskParcel;
  if (!p || !code(p, key)) return;
  play('click');
  const to = routeAt(key, gameState().t).region;
  if (p.spec && REGIONS[p.spec.region] && to !== p.spec.region && !(p.spec.alt && to === p.spec.alt.region)) {
    // A red label rides along with the present, instead of a message in the corner
    addFloat(p.mesh.getWorldPosition(new THREE.Vector3()), '❌ ' + p.spec.city + ' isn’t in ' + (to === 'AM' ? 'the ' : '') + REGIONS[to].name, true, p.mesh, true);
    play('buzz');
  }
  if (selected === p) renderInfo(true);
  refreshUI();
}

function bindControls() {
  const speed = $('speed', HTMLInputElement);
  speed.addEventListener('input', () => setSpeed(parseFloat(speed.value)));
  setSpeed(settings.speed);
  for (const key of SLEIGHS) {
    const root = $('sleigh' + key);
    const els = { root, name: role(root, 'name'), pill: role(root, 'pill'), route: role(root, 'route'), slots: role(root, 'slots'), express: role(root, 'express'), circling: role(root, 'circling'), goText: role(root, 'goText'), go: /** @type {HTMLButtonElement} */ (role(root, 'go')) };
    els.slots.innerHTML = '<i></i>'.repeat(9);
    els.go.addEventListener('click', () => doDispatch(key));
    sleighEls[key] = els;
  }
  $('codeA').addEventListener('click', () => doCode('A'));
  $('codeB').addEventListener('click', () => doCode('B'));
  const mute = $('mute');
  const showMute = () => { mute.textContent = isMuted() ? '🔕' : '🔔'; mute.setAttribute('aria-label', isMuted() ? 'Sound off' : 'Sound on'); };
  mute.addEventListener('click', () => { setMuted(!isMuted()); showMute(); });
  showMute();
  const eng = $('engineer');
  const showEng = () => { const on = document.body.classList.contains('engineer'); eng.classList.toggle('off', !on); eng.setAttribute('aria-label', on ? 'Engineer view on' : 'Engineer view off'); };
  eng.addEventListener('click', () => toggleEngineer());
  showEng();
  toggleEngineer = () => { document.body.classList.toggle('engineer'); showEng(); if (!engineerOn() && selected) select(null); };
  const music = $('music');
  const showMusic = () => { music.classList.toggle('off', !isMusicOn()); music.setAttribute('aria-label', isMusicOn() ? 'Music on' : 'Music off'); };
  music.addEventListener('click', () => { unlockAudio(); setMusicOn(!isMusicOn()); showMusic(); });
  showMusic();

  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', e => {
    unlockAudio();
    if (e.target instanceof HTMLInputElement && (e.target.type !== 'range' || !e.key.startsWith('Arrow'))) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!$('boardCard').hidden && !['l', 'L', 'Escape', ' ', 'm', 'M'].includes(e.key)) return;
    // Space and Esc pause the shift (the leaderboard card) and continue it. preventDefault keeps Space
    // from also pressing a focused button, such as a sleigh button.
    if ((e.key === ' ' || e.key === 'Escape') && (gameState().phase === 'playing' || !$('boardCard').hidden)) {
      e.preventDefault();
      if ($('boardCard').hidden) openBoard(); else closeBoard();
      return;
    }
    // Left and right as on screen: the Americas sleigh (B) is on the left, sleigh A on the right
    const k = e.key.toLowerCase();
    if (k === 'a') doDispatch('B');
    else if (k === 'd') doDispatch('A');
    else if (e.key === 'ArrowLeft') { e.preventDefault(); doCode('B'); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); doCode('A'); }
    else if (k === 'm') { setMuted(!isMuted()); showMute(); }
    else if (k === 'e') toggleEngineer();
    else if (k === 'r' && jamTarget()) snowballAtJam(); // a shortcut for keyboard fans; clicking the tray does the same
    else if (k === 'l') { if ($('boardCard').hidden) openBoard(); else closeBoard(); }
    else if (e.key === 'Escape' && !$('boardCard').hidden) closeBoard();
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setSpeed(settings.speed + (e.key === 'ArrowUp' ? 0.1 : -0.1)); }
    else if ((e.key === 'Enter' || e.key === ' ') && gameState().phase === 'ready') { e.preventDefault(); begin(); }
    else return;
  });
}

// ---------- Start and end cards ----------
function begin() {
  if (gameState().phase !== 'ready') return;
  unlockAudio();
  $('startCard').hidden = true;
  startShift(SEED);
  startMusic();
  play('whoosh');
  refreshUI();
}

function bindCards() {
  const best = loadBest();
  $('startBest').textContent = best != null ? 'Your best so far: ' + best + ' points'
    : 'Every shift is different, but just as hard for everyone. Compare scores on the leaderboard.';
  $('startBtn').addEventListener('click', begin);
  fetchRanking().then(r => {
    const top = r.top[0];
    if (!top) return;
    $('startLeader').textContent = '🏆 Best so far: ' + top.name + ' with ' + top.points.toLocaleString('en-US') + ' points · ' + r.players + (r.players === 1 ? ' player' : ' players') + ' so far';
    $('startLeader').hidden = false;
  }).catch(() => { /* no leaderboard here: just the personal best */ });
  bindBoard();
  $('againBtn').addEventListener('click', () => {
    const u = new URL(location.href);
    u.searchParams.set('go', '1');
    location.href = u.toString();
  });
  $('copyBtn').addEventListener('click', async () => {
    // The text stays hidden unless copying fails: then it shows, selected, to copy by hand
    try { await navigator.clipboard.writeText($('shareText').textContent || ''); $('copyBtn').textContent = 'Copied ✓ Paste it in the team chat'; }
    catch {
      $('shareText').hidden = false;
      getSelection()?.selectAllChildren($('shareText'));
      $('copyBtn').textContent = 'Copy the text above';
    }
  });
}

// ---------- Daily leaderboard (end card) ----------
let shareBase = '', shareUrl = '';
/** @type {{ points: number, score: Record<string, number> } | null} */
let finalScore = null;
/** @param {string} extra */
function setShare(extra) {
  $('shareText').textContent = shareBase + (extra ? '\n' + extra : '') + '\n' + shareUrl;
}
function askName() {
  const p = player();
  $('boardName', HTMLInputElement).value = p.name;
  $('boardForm').hidden = false;
  $('boardChange').hidden = true;
  $('boardMsg').textContent = '';
  $('boardName').focus();
}
async function post() {
  if (!finalScore) return;
  $('boardForm').hidden = true;
  $('boardWould').hidden = true;
  $('boardMsg').textContent = 'Posting your score…';
  try {
    const r = await postScore(finalScore.points, finalScore.score);
    renderRows($('boardRows'), r);
    const me = r.me;
    $('boardMsg').textContent = me ? 'As ' + player().name + ': your best is #' + me.rank + ' of ' + r.players + '.' : '';
    if (me) setShare('🏆 #' + me.rank + ' of ' + r.players);
    $('boardChange').hidden = false;
  } catch (err) {
    $('boardMsg').textContent = (err instanceof Error ? err.message : 'The leaderboard is not available') + '.';
    if (/name/i.test($('boardMsg').textContent || '')) askName();
  }
}
/**
 * The top 10, and your own row below them if you are further down. With ghost, a dashed "you?"
 * row shows where an unposted score would land.
 * @param {HTMLElement} tbody
 * @param {import('./leaderboard.js').Ranking} r
 * @param {{ rank: number, points: number } | null} [ghost]
 */
function renderRows(tbody, r, ghost = null) {
  // Rows below a ghost move down one place
  /** @param {import('./leaderboard.js').Row} x */
  const row = x => `<tr class="${x.me ? 'me' : ''}"><td class="r">${ghost && x.rank >= ghost.rank ? x.rank + 1 : x.rank}</td><td>${esc(x.name)}</td><td class="p">${x.points.toLocaleString('en-US')}</td></tr>`;
  const rows = r.top.map(row);
  if (ghost) {
    rows.splice(ghost.rank - 1, 0, `<tr class="ghost"><td class="r">${ghost.rank}</td><td>You?</td><td class="p">${ghost.points.toLocaleString('en-US')}</td></tr>`);
    if (rows.length > 10) rows.length = 10;
  }
  let html = rows.join('');
  if (r.me && r.me.rank > r.top.length) html += '<tr class="gap"><td colspan="3">⋯</td></tr>' + row(r.me);
  tbody.innerHTML = html;
}

// The leaderboard card, any time: from the start card, the 🏆 button or L. It pauses a shift.
let paused = false;
/** The shift stands still while the leaderboard card is open */
export const isPaused = () => paused;
function openBoard() {
  if (!$('endCard').hidden) return; // the end card shows the board already
  paused = gameState().phase === 'playing';
  $('boardCard').classList.toggle('paused', paused);
  $('boardEyebrow').textContent = paused ? '⏸ Paused' : 'North Pole Sort Centre';
  $('boardHint').hidden = !paused;
  $('boardClose').textContent = paused ? 'Continue' : 'Close';
  $('boardCard').hidden = false;
  $('boardCardMsg').textContent = 'Loading…';
  $('boardCardRows').innerHTML = '';
  fetchRanking().then(r => {
    $('boardCardMsg').textContent = (r.players ? r.players + (r.players === 1 ? ' player' : ' players') + ', each with their best score.' : 'No scores yet. Be the first!')
      + (r.me ? ' You’re #' + r.me.rank + '.' : '');
    renderRows($('boardCardRows'), r);
  }).catch(err => {
    $('boardCardMsg').textContent = (err instanceof Error ? err.message : 'The leaderboard is not available') + '.';
  });
  $('boardClose').focus();
}
function closeBoard() {
  $('boardCard').hidden = true;
  paused = false;
}
function bindBoard() {
  $('boardForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('boardName', HTMLInputElement).value.trim();
    if (!name) return;
    setPlayer(Array.from(name).slice(0, 20).join(''));
    post();
  });
  $('boardChange').addEventListener('click', askName);
  $('boardBtn').addEventListener('click', () => ($('boardCard').hidden ? openBoard() : closeBoard()));
  $('startBoard').addEventListener('click', openBoard);
  $('boardClose').addEventListener('click', closeBoard);
  // Switching to another tab or minimising the window pauses the shift too
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && gameState().phase === 'playing' && $('boardCard').hidden) openBoard();
  });
}

let ended = false;
function showEnd() {
  ended = true;
  stopMusic(5);
  const st = gameState(), s = st.score, pts = st.points;
  const before = saveBest(pts);
  $('endPoints').textContent = String(pts);
  const ratio = st.presents ? s.delivered / Math.max(1, st.presents - s.coal - s.ponies) : 0;
  $('endVerdict').textContent = s.wrong === 0 && s.missed === 0 && ratio > 0.9 ? 'Flawless. Santa wants you on the night shift.'
    : ratio > 0.8 ? 'A solid shift. The elves are impressed.'
    : ratio > 0.6 ? 'Most children will wake up happy.'
    : 'Rough night. Somewhere a reindeer is shaking its head.';
  /** @type {[string, string, number][]} name, how it was counted, points */
  const rows = [
    ['Delivered', s.delivered + ' × +' + SCORE.delivered, s.delivered * SCORE.delivered],
    ['Express on time ⚡', s.express + ' × +' + SCORE.express, s.express * SCORE.express],
    ['Streak bonus 🔥', 'best streak ' + s.bestStreak, s.streakBonus],
    ['Speed bonus 🚀', 'avg ' + st.avgSpeed.toFixed(1) + ' m/s · ×' + st.speedMultiplier.toFixed(2), s.speedBonus],
    ['Full sleighs', s.fullSleighs + ' × +' + SCORE.fullSleigh, s.fullSleighs * SCORE.fullSleigh],
    ['Elves caught 🧝', s.elves + ' of ' + s.elvesSeen, s.elves * SCORE.elf],
    ['Wrong sleigh', s.wrong + ' × −' + -SCORE.wrong, s.wrong * SCORE.wrong],
    ['Missed Christmas', s.missed + ' × −' + -SCORE.missed, s.missed * SCORE.missed],
    ['Laps', s.laps + ' × −' + -SCORE.lap, s.laps * SCORE.lap],
  ];
  // Rows that scored nothing are dimmed; rows that cost points are red
  $('endRows').innerHTML = rows.map(([name, how, pts]) =>
    `<tr class="${pts === 0 ? 'zero' : pts < 0 ? 'cost' : ''}"><td>${name}</td><td class="num">${how}</td><td class="num">${pts > 0 ? '+' : pts < 0 ? '−' : ''}${Math.abs(pts)}</td></tr>`).join('')
    + `<tr class="sub-row"><td colspan="3">Also: ${s.noReads} no-reads (${s.coded} coded by hand), ${s.coal} coal, ${s.ponies} ${s.ponies === 1 ? 'pony' : 'ponies'}`
    + (st.jamsFixed.length ? `, ${st.jamsFixed.length} ${st.jamsFixed.length === 1 ? 'jam' : 'jams'} fixed in ${(st.jamsFixed.reduce((a, b) => a + b, 0) / st.jamsFixed.length).toFixed(1)} s${st.jamsFixed.length > 1 ? ' on average' : ''}` : '')
    + (st.jamsPrevented ? `, ${st.jamsPrevented} ${st.jamsPrevented === 1 ? 'jam' : 'jams'} caught early` : '')
    + (st.jamsAuto ? `, ${st.jamsAuto} freed by the elves` : '')
    + (st.broken ? `, ${st.broken} ${st.broken === 1 ? 'present' : 'presents'} broken by snowballs (counted as missed)` : '') + '</td></tr>';
  $('endBest').textContent = before == null ? 'Your first shift.'
    : pts > before ? 'Your best was ' + before + '.' : 'Your best so far: ' + before + '.';
  $('endNewBest').hidden = !(before != null && pts > before);
  // Achievements: this shift's light up (NEW! the first time), the others are grey with how to earn them
  const had = loadBadges(), got = st.achievements;
  saveBadges([...had, ...got]);
  $('endBadges').innerHTML = ACHIEVEMENTS.map(a => {
    const on = got.includes(a.id), fresh = on && !had.includes(a.id);
    return `<span class="badge${on ? ' on' : had.includes(a.id) ? ' had' : ''}" title="${esc(a.name + ': ' + a.how)}">`
      + `${fresh ? '<em>New</em>' : ''}<i>${a.icon}</i><b>${esc(a.name)}</b></span>`;
  }).join('');
  // The tiles say it all (lit, faded, grey; hover for how); a line only for the rare perfect night
  const perfect = got.length === ACHIEVEMENTS.length;
  $('endBadgeNote').textContent = perfect ? 'All ' + ACHIEVEMENTS.length + ' in one shift! 🎄 A perfect night.' : '';
  $('endBadgeNote').hidden = !perfect;
  const url = location.origin + location.pathname;
  shareBase = `🎄 North Pole Sort Centre · ${pts} pts\n`
    + `🛷 ${s.delivered} delivered · ❌ ${s.wrong} wrong · ⏰ ${s.missed} missed · 🔥 ${s.bestStreak} streak · 🧝 ${s.elves}/${s.elvesSeen}`
    + (got.length ? '\n' + ACHIEVEMENTS.filter(a => got.includes(a.id)).map(a => a.icon + ' ' + a.name).join(' · ') : '');
  shareUrl = url;
  setShare('');
  $('endCard').hidden = false;
  finalScore = { points: pts, score: s };
  if (player().name) post(); else { askName(); preview(pts); }
}
/**
 * Before you post: the top 10 already, and where this score would land
 * @param {number} pts
 */
function preview(pts) {
  fetchRanking().then(r => {
    if (!$('boardForm').hidden) {
      const above = r.top.filter(x => x.points >= pts).length;
      const rank = above < 10 ? above + 1 : null;
      $('boardWould').textContent = !r.players ? 'Nobody is on the board yet: you’d be #1!'
        : rank ? pts.toLocaleString('en-US') + ' points would be #' + rank + ' of ' + (r.players + 1) + '.'
        : pts.toLocaleString('en-US') + ' points: just outside the top 10.';
      $('boardWould').hidden = false;
      renderRows($('boardRows'), r, rank ? { rank, points: pts } : null);
    }
  }).catch(() => { /* no leaderboard here: the form alone */ });
}

// ---------- Present information panel ----------
/** @type {Parcel[]} */
const scanHist = [];
/** @type {Parcel | null} */
let lastScanned = null;
/** @type {Parcel | null} */
let selected = null;
const shown = () => selected || lastScanned;

/** @param {Parcel} p */
function sleighText(p) {
  if (p.dest === 'X') return p.missed ? 'Missed its sleigh → dump chute' : p.kind === 'pony' ? 'Out of gauge → dump chute' : 'Dump chute';
  if (p.noRead) return 'Unknown: needs coding';
  return sleighOf(p) + (p.dest === 'A' ? ' (green, right)' : ' (red, left)') + (p.coded === 'hand' ? ' · hand-coded' : '');
}

/** "Europe sleigh": the sleigh a present is routed to, by where that sleigh goes now @param {Parcel} p */
function sleighOf(p) {
  return p.dest === 'X' ? 'dump chute' : REGIONS[routeAt(p.dest, gameState().t).region].name + ' sleigh';
}

/** @param {Parcel} p @returns {string} */
function statusOf(p) {
  switch (p.state) {
    case 'belt': return isWaitingToMerge(p) ? 'At the end of the infeed, waiting for a free tray' : 'On the infeed belt';
    case 'robot': return 'Held by the robot';
    case 'inducting': return 'Merging onto tray ' + trayNo(p);
    case 'carrier': {
      const lap = p.recirc ? ' · lap ' + (p.recirc + 1) : '';
      if (p.noRead) return 'On tray ' + trayNo(p) + ', going round until the coding desk sends it somewhere' + lap;
      if (p.dest === 'X') return 'On tray ' + trayNo(p) + ', heading for the dump chute' + lap;
      return 'On tray ' + trayNo(p) + ', heading for the ' + sleighOf(p) + lap;
    }
    case 'chute': return 'Sliding down to the ' + sleighOf(p);
    case 'bin': return 'On the ' + sleighOf(p) + ', waiting to be dispatched';
    case 'removing': case 'collected': return p.dest === 'X' ? 'Taken away from the dump chute' : 'Flying to ' + p.label.city + ' 🦌';
    default: return unreachable(p.state);
  }
}

/** @param {never} x a value the type checker has shown cannot occur @returns {never} */
function unreachable(x) {
  throw new Error('Unexpected value: ' + x);
}

/** @param {boolean} [flash] */
function renderInfo(flash) {
  const p = shown();
  $('infoMode').textContent = selected ? 'Selected present' : 'Last scanned';
  $('follow').hidden = !selected;
  if (!p) return;
  $('lgId').textContent = pid(p);
  const wt = p.weighed, dm = p.measured;
  const volKg = dm ? dm.L * dm.W * dm.H / 1000 / 5000 : null;
  $('wKg').textContent = wt ? wt.kg.toFixed(2) : '—';
  $('wVol').textContent = volKg != null ? volKg.toFixed(2) : '—';
  $('wChg').textContent = wt && volKg != null ? Math.max(wt.kg, volKg).toFixed(2) : '—';
  $('wDen').textContent = wt && dm ? String(Math.round(wt.kg / (dm.L * dm.W * dm.H / 1e9))) : '—';
  $('wNote').textContent = !wt ? 'Not weighed yet.'
    : p.kind === 'pony' ? 'Heavier than a sleigh-load of presents. That is no ordinary parcel.'
    : p.kind === 'coal' ? 'Dense. Very dense. Someone has been naughty.'
    : volKg == null ? 'Volumetric weight follows once the light grid has measured it.'
    : volKg > wt.kg ? 'Light for its size: charged on volumetric weight (L × W × H in cm ÷ 5000).'
    : 'Charged on actual weight; it is heavier than its volumetric weight.';
  const pill = $('lgDest');
  const s = p.scanned, lb = p.label;
  if (s) {
    pill.textContent = p.noRead ? 'No-read' : p.dest === 'X' ? 'Dump chute' : REGIONS[routeAt(p.dest, gameState().t).region].name;
    pill.className = 'pill ' + (p.noRead ? 'closed' : p.dest === 'X' ? 'none' : p.dest.toLowerCase());
    $('kBarcode').textContent = p.noRead ? '(00) ▒▒▒▒▒▒▒ cocoa ▒▒▒▒' : lb.sscc;
    $('kDest').textContent = lb.city;
    $('kRoute').textContent = sleighText(p);
    $('kService').innerHTML = esc(lb.service) + (lb.fragile ? '<span class="tag" style="color: var(--stop)">Fragile</span>' : '');
    $('kRead').textContent = p.noRead ? 'No-read · barcode unreadable · send it from the coding desk'
      : p.coded === 'hand' ? 'Coded by hand at the coding desk'
      : 'Good read · Code 128 · ' + s.ms + ' ms';
  } else {
    pill.textContent = 'Not scanned';
    pill.className = 'pill none';
    for (const k of ['kBarcode', 'kDest', 'kRoute', 'kService']) $(k).textContent = '—';
    $('kRead').textContent = 'Not past the scanner yet.';
  }
  $('lgL').textContent = dm ? String(dm.L) : '—';
  $('lgW').textContent = dm ? String(dm.W) : '—';
  $('lgH').textContent = dm ? String(dm.H) : '—';
  $('lgV').textContent = dm ? dm.vol : '—';
  $('kStatus').textContent = statusOf(p);
  if (flash) {
    const card = $('lgCard');
    card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
  }
}

/** @param {Parcel} p */
function histRow(p) {
  const where = p.noRead ? '<i class="dot x"></i> ?' : p.dest === 'X' ? '<i class="dot x"></i> –' : '<i class="dot ' + p.dest.toLowerCase() + '"></i> ' + (p.dest === 'A' ? 'right' : 'left');
  return '<tr><td>' + pid(p) + '</td><td>' + esc(p.spec ? p.spec.city : p.label.city) + '</td><td>' + (p.weighed ? p.weighed.kg.toFixed(1) : '—') + '</td><td>' + where + '</td></tr>';
}
function renderHist() {
  $('lgHist').innerHTML = scanHist.map(histRow).join('');
}

/** @param {Parcel} p */
function onScanned(p) {
  lastScanned = p;
  scanHist.unshift(p);
  scanHist.length = Math.min(scanHist.length, 6);
  renderHist();
  if (!selected) renderInfo(true);
}

// Selecting a present outlines it and pins it in the info panel; a no-read also goes on the coding desk
const outlineMat = new THREE.LineBasicMaterial({ color: 0xffd166 });
/** @type {THREE.LineSegments | null} */
let outline = null;
/** @param {Parcel | null} p */
function select(p) {
  if (outline && selected) { selected.mesh.remove(outline); outline.geometry.dispose(); outline = null; }
  selected = p;
  if (p) {
    outline = new THREE.LineSegments(new THREE.EdgesGeometry(p.mesh.geometry), outlineMat);
    outline.scale.setScalar(1.06);
    p.mesh.add(outline);
    if (p.noRead) deskParcel = p;
  }
  renderInfo(true);
  refreshUI();
}

function bindInfoPanel() {
  onInfeed('scanned', onScanned);
  for (const type of /** @type {const} */ (['weighed', 'measured'])) {
    onInfeed(type, p => { if (shown() === p) renderInfo(true); });
  }
  $('follow').addEventListener('click', () => select(null));
}

/** A present's city, or both cities for a double read @param {import('./wave.js').Spec} sp @param {string} sep */
const cityOf = (sp, sep) => sp.alt ? sp.city + sep + sp.alt.city : sp.city;

// ---------- No-read markers: a red tag with the city floats over every present that needs coding ----------
// (the scanner couldn't read the barcode, but a person can read the address: that is what coding is)
/** @param {string} city */
function markerTexture(city) {
  const [c, x] = drawing(256, 96);
  x.fillStyle = '#c4202f';
  x.beginPath(); x.roundRect(4, 4, 248, 88, 44); x.fill();
  x.strokeStyle = '#ffffff'; x.lineWidth = 6; x.stroke();
  x.fillStyle = '#ffffff'; x.textBaseline = 'middle';
  x.font = 'bold 60px "Barlow Condensed", "Arial Narrow", sans-serif'; x.textAlign = 'left'; x.fillText('?', 26, 52);
  x.font = '600 40px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText(city, 68, 50, 170);
  return new THREE.CanvasTexture(c);
}
/** @type {Map<Parcel, THREE.Sprite>} */
const markers = new Map();
let markerT = 0;
// ---------- Points floating up from the 3D view ----------
// A label (label: true) is a short explanation in smaller type that rides along with what it
// explains (follow) and stays a little longer
/** @type {{ el: HTMLElement, at: THREE.Vector3, t: number, life: number, rise: number, follow: THREE.Object3D | null }[]} */
const floats = [];
/** @param {THREE.Vector3} at @param {string} text @param {boolean} bad @param {THREE.Object3D | null} [follow] @param {boolean} [label] @param {number} [secs] */
function addFloat(at, text, bad, follow = null, label = false, secs = 0) {
  const el = document.createElement('div');
  el.className = 'float' + (bad ? ' bad' : '') + (label ? ' label' : '');
  el.textContent = text;
  $('floats').append(el);
  floats.push({ el, at: at.clone(), t: 0, life: secs || (label ? 3 : 1.8), rise: label ? 0.6 : 1.6, follow });
}
const proj = new THREE.Vector3();
/** @param {number} dt */
function updateFloats(dt) {
  for (const f of floats.slice()) {
    if (!isPaused()) f.t += dt;
    const k = f.t / f.life;
    if (k >= 1) { f.el.remove(); floats.splice(floats.indexOf(f), 1); continue; }
    if (f.follow && f.follow.parent) f.follow.getWorldPosition(f.at);
    proj.copy(f.at); proj.y += (f.follow ? 1.4 : 0) + k * f.rise; // above the present and the elf on it
    proj.project(camera);
    f.el.style.left = ((proj.x + 1) / 2 * innerWidth) + 'px';
    f.el.style.top = ((1 - proj.y) / 2 * innerHeight) + 'px';
    f.el.style.opacity = String(k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
    if (!f.el.classList.contains('label')) f.el.style.fontSize = (30 + 10 * Math.min(1, f.t * 6) - 10 * Math.min(1, f.t * 3)) + 'px';
  }
}

// ---------- Incident banner ----------
/** @type {ReturnType<typeof setTimeout> | undefined} */
let bannerTimer;
/** @param {{ title: string, sub: string, log: string, stay?: boolean }} b @param {boolean} bad */
function showBanner(b, bad) {
  const el = $('banner');
  $('bannerTitle').textContent = b.title;
  $('bannerSub').textContent = b.sub;
  $('bannerLog').textContent = b.log;
  el.className = 'banner' + (bad ? ' bad' : '');
  el.hidden = false;
  clearTimeout(bannerTimer);
  // A jam's banner stays until the jam is over (bannerOff)
  if (!b.stay) bannerTimer = setTimeout(() => { el.hidden = true; }, 3400);
}

/** Everything that animates every frame on top of the simulation @param {number} dt */
export function updateMarkers(dt) {
  updateFx(dt);
  updateElf(dt);
  updateJam(dt);
  updateSurprises(dt);
  updateJamTag();
  updateSnow(dt);
  updateFloats(dt);
  markerT += dt;
  const want = new Set(codingQueue());
  for (const [p, sp] of markers) if (!want.has(p)) { scene.remove(sp); sp.material.map?.dispose(); sp.material.dispose(); markers.delete(p); }
  for (const p of want) {
    let sp = markers.get(p);
    if (!sp) {
      sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(p.spec ? cityOf(p.spec, ' / ') : ''), depthTest: false }));
      sp.renderOrder = 10;
      scene.add(sp);
      markers.set(p, sp);
    }
    const big = (p === deskParcel ? 0.75 : 0.55) * (1 + (p === deskParcel ? 0.08 : 0) * Math.sin(markerT * 6));
    sp.scale.set(big * 2.67, big, 1);
    sp.position.copy(p.mesh.position);
    sp.position.y += p.h / 2 + 0.55;
  }
}

// ---------- Clicking in the 3D view ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
/** @param {PointerEvent} e */
function aim(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}
/**
 * A wrapped present near the pointer on screen (within NEAR_PX of its top), for snowball surprises:
 * presents are small and move, so the click needn't land exactly on the box. Call after aim.
 * @returns {Parcel | null}
 */
function presentNear() {
  const r = canvas.getBoundingClientRect();
  const px = (ndc.x + 1) / 2 * r.width, py = (1 - ndc.y) / 2 * r.height;
  let best = null, bestD = NEAR_PX;
  for (const p of allParcels()) {
    if (!(canOpen(p) || isOpened(p)) || !['belt', 'inducting', 'carrier', 'chute', 'bin'].includes(p.state)) continue;
    p.mesh.getWorldPosition(proj);
    proj.y += p.h / 2;
    proj.project(camera);
    const d = Math.hypot((proj.x + 1) / 2 * r.width - px, (1 - proj.y) / 2 * r.height - py);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}
const NEAR_PX = 45;

/** @returns {Parcel | null} call after aim */
/** A present waiting for coding under the pointer: its red tag or the present itself @returns {Parcel | null} */
function hitNoRead() {
  const tags = [...markers.entries()];
  const t = ray.intersectObjects(tags.map(([, sp]) => sp), false)[0];
  if (t) { const e = tags.find(([, sp]) => sp === t.object); if (e) return e[0]; }
  const p = hitParcel();
  return p && p.noRead && codingQueue().includes(p) ? p : null;
}

function hitParcel() {
  const meshes = allParcels().map(p => p.mesh);
  const hit = ray.intersectObjects(meshes, true)[0];
  if (!hit) return null;
  /** @type {THREE.Object3D | null} */
  let o = hit.object;
  while (o && !o.userData.parcel) o = o.parent;
  return o ? o.userData.parcel : null;
}
/** A label over the jammed tray that counts down the snowballs it still needs */
function updateJamTag() {
  const tag = $('jamTag'), tray = jamTarget(), j = gameState().jam;
  tag.hidden = !tray || !j || j.phase !== 'jammed'; // while it rattles, its own label says what to do
  if (!tray || !j) return;
  tag.textContent = j.hits === 0 ? '❄ ' + JAM_HITS + ' snowballs!' : '❄ ' + (JAM_HITS - j.hits) + ' more!';
  proj.copy(tray.position).setY(3.1).project(camera); // above the beacon
  tag.style.left = ((proj.x + 1) / 2 * innerWidth) + 'px';
  tag.style.top = ((1 - proj.y) / 2 * innerHeight) + 'px';
}

// The arm needs a moment between snowballs, so aiming beats clicking fast
const RELOAD_MS = 500;
let lastThrow = -1e9;
/** Can a snowball be thrown now? Starts the reload when it can. */
function ready() {
  const now = performance.now();
  if (now - lastThrow < RELOAD_MS) return false;
  lastThrow = now;
  return true;
}
/**
 * On landing: did it hit the jammed tray's cane where the tray is now? While the tray still moves
 * (the warning), the ball doesn't steer, so you have to aim ahead of it.
 * @param {THREE.Vector3} at
 */
const landsOnJam = at => () => { if (!jamCatches(at)) return false; hitJam(); return true; };
/** R: a snowball at the tray where it is now (a hit once it has stopped; while it moves, it misses) */
function snowballAtJam() {
  const tray = jamTarget();
  if (!tray || !ready()) return;
  const at = tray.position.clone().setY(1.1);
  throwSnowball(at, new THREE.Vector3(0, 1, 0), landsOnJam(at));
}

function bindPointer() {
  /** @type {{ x: number, y: number } | null} */
  let downAt = null;
  canvas.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', e => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5 || e.button !== 0) return;
    downAt = null;
    aim(e);
    // A no-read on the loop, or its red tag: it goes to the coding desk (the mouse player's way to pick one)
    const nr = hitNoRead();
    if (nr) { deskParcel = nr; play('click'); refreshUI(); return; }
    // The cane in a rattling or jammed tray: the ball flies to where you clicked; it counts if the cane is there when it lands
    const onCane = jamPoint(ray);
    if (onCane) { if (ready()) throwSnowball(onCane, new THREE.Vector3(0, 1, 0), () => { landsOnJam(onCane)(); return true; }); return; }
    if (elfHit(ray)) {
      if (!ready()) return;
      // Caught with a snowball
      const at = new THREE.Vector3(), elfObj = scene.getObjectByName('elf');
      elfObj?.getWorldPosition(at);
      at.y += 0.6;
      if (catchElf(at.clone().setY(at.y + 0.2), false)) throwSnowball(at, ray.ray.direction.clone().negate(), () => hideElf(true), elfObj);
      return;
    }
    // In the engineer view a click on a present shows its readings; otherwise it gets a snowball too
    const hp = engineerOn() ? hitParcel() : null;
    if (hp) { select(hp); return; }
    if (selected) select(null);
    // Anywhere else: a snowball at whatever is there
    if (!ready()) return;
    const hit = ray.intersectObjects(scene.children, true).find(h => h.object instanceof THREE.Mesh && h.object.visible
      && !(Array.isArray(h.object.material) ? false : h.object.material.transparent && h.object.material.opacity === 0));
    if (hit) {
      const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      // A wrapped present: it pops open with a toy inside when the snowball lands (only for fun: no points)
      let o = /** @type {THREE.Object3D | null} */ (hit.object);
      while (o && !o.userData.parcel) o = o.parent;
      const direct = o ? /** @type {Parcel} */ (o.userData.parcel) : null;
      const present = (direct && (canOpen(direct) || isOpened(direct)) ? direct : null) || presentNear();
      if (present && (canOpen(present) || isOpened(present))) {
        throwSnowball(hit.point, normal, () => {
          if (jamTarget() && landsOnJam(hit.point)()) return true;
          // First hit: the surprise. Another one, once it's closed again: it breaks (if it's still on the belt or the loop)
          if (canOpen(present)) { openPresent(present); play('boing'); }
          else if (isOpened(present) && breakPresent(present)) smashPresent(present);
          return true;
        }, present.mesh, present.h / 2);
        return;
      }
      // Aimed ahead of a moving jammed tray, it can still catch the cane when it lands
      throwSnowball(hit.point, normal, jamTarget() ? landsOnJam(hit.point) : undefined);
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (e.buttons) return;
    aim(e);
    canvas.style.cursor = elfHit(ray) || jamHit(ray) || hitNoRead() || (engineerOn() && hitParcel()) ? 'pointer' : 'crosshair';
  });
}

// ---------- Public ----------
export function initUI() {
  bindControls();
  bindCards();
  bindInfoPanel();
  bindPointer();
  onGame(e => {
    if (e.msg) toast(e.msg, e.tone);
    if (e.banner) showBanner(e.banner, e.tone === 'bad');
    if (e.bannerOff) { clearTimeout(bannerTimer); $('banner').hidden = true; }
    if (e.float) addFloat(e.float.at, e.float.text, e.tone === 'bad', e.float.follow, e.float.label, e.float.secs);
    if (e.streakBroken) { brokenStreak = e.streakBroken; brokenLeft = 1.6; refreshUI(); }
    if (e.sound) play(e.sound);
  });
  refreshUI();
  if (params.has('go')) {
    // Play again: start at once, and take ?go out of the address so a refresh shows the start card
    const u = new URL(location.href);
    u.searchParams.delete('go');
    history.replaceState(null, '', u.toString());
    begin();
  }
}

/** One frame of the game for the animation loop: rules, then the panels when due @param {number} dt */
export function tickGame(dt) {
  updateGame(dt);
  ageToasts(dt);
  brokenLeft -= dt;
  if (!ended && gameState().phase === 'over') { refreshUI(); showEnd(); }
}

export function refreshUI() {
  const st = gameState();
  $('clock').textContent = st.clock;
  // The speed bonus so far: it follows the shift's average speed, not the speed right now
  $('bonusOut').textContent = st.phase === 'ready' ? 'Faster than 2.4 m/s on average: up to 1.5× the points'
    : 'Shift average ' + st.avgSpeed.toFixed(1) + ' m/s → points ×' + st.speedMultiplier.toFixed(2);
  $('bonusOut').classList.toggle('on', st.speedMultiplier > 1.005);
  $('clock').classList.toggle('late', st.phase === 'playing' && st.t > 160);
  $('score').textContent = String(st.points);
  const streak = $('streak');
  // A broken streak: the badge shows the lost streak crossed out in red for a moment
  const broken = brokenLeft > 0 && st.streak < 2;
  streak.hidden = st.streak < 2 && !broken;
  streak.textContent = broken ? '💥 ' + brokenStreak + ' in a row · broken' : '🔥 ' + st.streak + ' in a row' + (st.multiplier > 1 ? ' · ×' + st.multiplier : '');
  streak.classList.toggle('hot', !broken && st.multiplier > 1);
  streak.classList.toggle('broken', broken);
  $('hud').hidden = st.phase === 'ready';
  for (const sl of st.sleighs) {
    const el = sleighEls[sl.key];
    if (!el) continue;
    const away = sl.mode === 'away', gone = sl.mode === 'gone';
    el.pill.textContent = gone ? 'Gone' : sl.closing ? 'Last call' : away ? 'Away · ' + Math.ceil(sl.back) + ' s' : sl.onBoard >= sl.cap ? 'Full' : 'Loading';
    el.pill.className = 'pill' + (gone || away ? ' closed' : sl.closing || sl.onBoard >= sl.cap ? ' full' : '');
    el.name.textContent = sl.regionName;
    el.route.textContent = 'leaves ' + sl.leaves;
    const slots = el.slots.children;
    for (let i = 0; i < slots.length; i++) slots[i].className = i < sl.onBoard ? 'on' + (sl.express[i] ? ' x' : '') : i < sl.onBoard + sl.sliding ? 'coming' : '';
    el.express.hidden = sl.expressLeft == null || sl.mode !== 'loading';
    if (sl.expressLeft != null) {
      el.express.textContent = '⚡ leave within ' + sl.expressLeft + ' s';
      el.express.classList.toggle('urgent', sl.expressLeft <= 10);
    }
    el.circling.hidden = !sl.circling || gone;
    el.circling.textContent = '↻ ' + sl.circling + ' going round';
    el.go.disabled = st.phase !== 'playing' || sl.mode !== 'loading' || sl.closing || sl.onBoard === 0;
    el.goText.innerHTML = 'Dispatch' + (sl.mode === 'loading' && !sl.closing && st.phase === 'playing' ? ' <small>' + sl.onBoard + '/' + sl.cap + '</small>' : '');
    el.root.classList.toggle('ready', !el.go.disabled && sl.onBoard >= sl.cap);
    el.root.classList.toggle('almost', !el.go.disabled && sl.onBoard >= sl.cap - 2 && sl.onBoard < sl.cap);
  }
  // Coding desk: the selected no-read, or else the oldest one
  const q = codingQueue();
  if (!deskParcel || !q.includes(deskParcel)) deskParcel = q[0] || null;
  $('deskCount').textContent = st.outage ? 'Scanner down · ' + st.outage + ' s' : q.length + ' waiting';
  $('deskCount').className = 'pill ' + (q.length || st.outage ? 'closed' : 'none');
  $('deskEmpty').hidden = !!deskParcel;
  $('deskEmpty').textContent = st.outage ? 'Scanner rebooting: every present that passes it now lands here for coding.' : 'Every label read fine. Nothing to code.';
  const next = q.filter(x => x !== deskParcel).slice(0, 3).map(x => x.spec ? cityOf(x.spec, ' or ') : '?');
  $('deskNext').hidden = !next.length;
  $('deskNext').textContent = 'Next: ' + next.join(', ') + (q.length > 4 ? ' …' : '');
  $('deskCard').hidden = !deskParcel;
  const p = deskParcel;
  if (p && p.spec) {
    $('deskId').textContent = pid(p) + (p.recirc ? ' · lap ' + (p.recirc + 1) : '');
    $('deskCity').textContent = (p.spec.express ? '⚡ ' : '') + cityOf(p.spec, ' or ');
    $('deskCountry').textContent = p.spec.alt ? '🏷️🏷️ Double read: either sleigh is right' : p.spec.country;
    $('deskCity').parentElement?.classList.toggle('double', !!p.spec.alt);
  }
  $('codeAName').textContent = REGIONS[routeAt('A', st.t).region].name;
  $('codeBName').textContent = REGIONS[routeAt('B', st.t).region].name;
  const s = st.score;
  $('stDelivered').textContent = String(s.delivered);
  $('stWrong').textContent = String(s.wrong);
  $('stLaps').textContent = String(s.laps);
  $('stSack').textContent = String(st.sack);
  const sp = shown();
  if (sp) $('kStatus').textContent = statusOf(sp);
  if (scanHist.length) renderHist();
}

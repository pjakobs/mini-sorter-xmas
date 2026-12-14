// Small synthesised sounds (Web Audio), so the game needs no sound files, and the quiet background
// music from music.js. The audio context is created on the first click (browsers only allow sound
// after the user has done something). M mutes everything; the music has its own switch.
import { room, ambient } from './music.js';

/** @type {AudioContext | null} */
let ac = null;
let muted = false;
try { muted = localStorage.getItem('nps-muted') === '1'; } catch { /* storage may be unavailable */ }

export const isMuted = () => muted;
/** @param {boolean} m */
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('nps-muted', m ? '1' : '0'); } catch { /* ignore */ }
  setMusicLevel(0.5);
}

// ---------- Background music ----------
const MUSIC_LEVEL = 0.2; // well under the effects: background, never in the way
const CHORD_SECS = 4.8, CHUNK = 4; // the ambience is scheduled four chords at a time, a few seconds ahead
let musicOn = true;
try { musicOn = localStorage.getItem('nps-music') !== '0'; } catch { /* ignore */ }
let musicPlaying = false, nextChunk = 0, chunkNo = 0;
/** @type {GainNode | null} */
let musicGain = null;
/** @type {AudioNode | null} */
let musicIn = null;
/** @type {ReturnType<typeof setInterval> | undefined} */
let musicTimer;
const musicLevel = () => musicPlaying && musicOn && !muted && !document.hidden ? MUSIC_LEVEL : 0;
/** Fades the music to where it should be now @param {number} secs */
function setMusicLevel(secs) {
  if (!ac || !musicGain) return;
  const g = musicGain.gain, t = ac.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(musicLevel(), t + secs);
}
function scheduleMusic() {
  if (!ac || !musicIn) return;
  while (musicPlaying && nextChunk < ac.currentTime + 6) {
    nextChunk = ambient(ac, musicIn, Math.max(nextChunk, ac.currentTime + 0.05), CHUNK * CHORD_SECS, CHORD_SECS, 7 + chunkNo++);
  }
}
export const isMusicOn = () => musicOn;
/** @param {boolean} on */
export function setMusicOn(on) {
  musicOn = on;
  try { localStorage.setItem('nps-music', on ? '1' : '0'); } catch { /* ignore */ }
  setMusicLevel(0.8);
}
// Starts the ambience (call after unlockAudio); it fades in
export function startMusic() {
  if (!ac || musicPlaying) return;
  if (!musicGain) {
    musicGain = ac.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(ac.destination);
    musicIn = room(ac, musicGain);
  }
  musicPlaying = true;
  nextChunk = ac.currentTime + 0.1;
  scheduleMusic();
  musicTimer = setInterval(scheduleMusic, 1000);
  setMusicLevel(3);
}
/** Fades the music out @param {number} secs */
export function stopMusic(secs = 4) {
  musicPlaying = false;
  clearInterval(musicTimer);
  setMusicLevel(secs);
}
// Silent while the tab is in the background (the game pauses there too)
document.addEventListener('visibilitychange', () => setMusicLevel(0.5));
/** The music dips while an effect plays, so the effects always come through @param {number} secs */
function duck(secs) {
  if (!ac || !musicGain || !musicLevel()) return;
  const g = musicGain.gain, t = ac.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(musicLevel() * 0.35, t + 0.05);
  g.setValueAtTime(musicLevel() * 0.35, t + secs);
  g.linearRampToValueAtTime(musicLevel(), t + secs + 0.6);
}
// Call from a click or key handler
export function unlockAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
  try { ac = new AudioContext(); } catch { ac = null; }
}

/**
 * One note: frequency (Hz), start delay and length (s), wave shape and volume
 * @param {number} f
 * @param {number} at
 * @param {number} len
 * @param {OscillatorType} [type]
 * @param {number} [vol]
 */
function note(f, at, len, type = 'sine', vol = 0.18) {
  if (!ac || muted) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

/** @type {AudioBuffer | null} one second of white noise, for sleigh bells and the take-off swoosh */
let noise = null;
/**
 * A burst of filtered noise: band-pass around freq (Q sets how narrow), sweeping to freqTo
 * @param {number} at start delay (s)
 * @param {number} len
 * @param {number} freq
 * @param {number} vol
 * @param {number} [q]
 * @param {number} [freqTo]
 */
function hiss(at, len, freq, vol, q = 1, freqTo = freq) {
  if (!ac || muted) return;
  if (!noise) {
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + at;
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = noise;
  f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(freqTo, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.01, len / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(ac.destination);
  src.start(t, Math.random() * 0.5);
  src.stop(t + len + 0.02);
}
/**
 * One shake of a strap of sleigh bells, computed sample by sample: 14 tiny bells, high and each
 * at its own pitch, and in each one a loose pellet that rattles and strikes it 5–9 times in about
 * a tenth of a second. Every strike rings at a few inharmonic partials and dies away fast; the
 * many quick, irregular strikes together make the shimmering "tsjing".
 * @param {BaseAudioContext} ctx
 * @returns {AudioBuffer}
 */
function shakeBuffer(ctx) {
  const sr = ctx.sampleRate, len = Math.floor(sr * 0.5);
  const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  const PARTIALS = [[1, 1], [1.48, 0.55], [2.19, 0.35], [2.87, 0.2]];
  for (let b = 0; b < 14; b++) {
    const f = 4500 + Math.random() * 4500;
    const strikes = 5 + Math.floor(Math.random() * 5);
    let t = Math.random() * 0.02;
    for (let k = 0; k < strikes; k++) {
      const amp = (1 - k / (strikes + 1)) * (0.6 + Math.random() * 0.4);
      const tau = 0.025 + Math.random() * 0.03; // ring time of this strike
      const n0 = Math.floor(t * sr), n1 = Math.min(len, n0 + Math.floor(tau * 5 * sr));
      for (const [mul, a] of PARTIALS) {
        const w = 2 * Math.PI * f * mul / sr, ph = Math.random() * 6.28, dec = Math.exp(-1 / (tau * sr * (1.3 - mul * 0.15)));
        let e = amp * a;
        for (let n = n0; n < n1; n++) { d[n] += e * Math.sin(w * (n - n0) + ph); e *= dec; }
      }
      t += 0.008 + Math.random() * 0.022; // the pellet bounces irregularly
    }
  }
  // The pellets' "tsj": a short burst of very bright noise at the start
  let prev = 0;
  for (let n = 0; n < sr * 0.06; n++) {
    const x = Math.random() * 2 - 1, hp = x - prev; prev = x;
    d[n] += hp * 0.5 * Math.exp(-n / (sr * 0.015));
  }
  let peak = 0;
  for (let n = 0; n < len; n++) peak = Math.max(peak, Math.abs(d[n]));
  for (let n = 0; n < len; n++) d[n] /= peak;
  return buf;
}
/** @type {AudioBuffer[]} a few different shakes, made once */
let shakes = [];
/**
 * Sleigh bells: "tsjing, tsjing, tsjing", shakes in a long-short galloping rhythm, each one of the
 * computed shakes at a slightly different speed so no two sound the same
 * @param {number} at delay (s)
 * @param {number} count
 * @param {number} [vol]
 * @param {number} [gap] seconds between shakes
 */
function sleighBells(at, count, vol = 1, gap = 0.24) {
  if (!ac) return;
  if (!shakes.length) shakes = [0, 1, 2, 3].map(() => shakeBuffer(/** @type {AudioContext} */ (ac)));
  let t = ac.currentTime + at;
  for (let k = 0; k < count; k++, t += gap * (k % 2 ? 1.15 : 0.85)) {
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = shakes[k % shakes.length];
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    g.gain.value = 0.16 * vol * (k % 2 === 0 ? 1 : 0.75);
    src.connect(g).connect(ac.destination);
    src.start(t);
  }
}

/** @param {'bells' | 'buzz' | 'blip' | 'whoosh' | 'fanfare' | 'click' | 'elf' | 'alarm' | 'throw' | 'poof' | 'jingle'} name */
export function play(name) {
  if (!ac || muted) return;
  if (name !== 'click' && name !== 'throw' && name !== 'poof' && name !== 'jingle') duck(name === 'fanfare' ? 1.2 : 0.8);
  switch (name) {
    case 'bells': // a sleigh takes off: sleigh bells, a swoosh up and a cheerful rising C major
      sleighBells(0, 4);
      hiss(0.3, 0.7, 500, 0.07, 0.8, 3000);
      [1047, 1319, 1568, 2093].forEach((f, i) => note(f, 0.15 + i * 0.075, 0.45, 'sine', 0.08));
      break;
    case 'fanfare': // full sleigh or end of shift: bells, then a longer major arpeggio that lands on a chord
      sleighBells(0, 6);
      hiss(0.3, 0.8, 500, 0.07, 0.8, 3500);
      [784, 988, 1175, 1568].forEach((f, i) => note(f, 0.1 + i * 0.09, 0.9, 'triangle', 0.11));
      [1568, 1976, 2349].forEach(f => note(f, 0.5, 0.9, 'sine', 0.05));
      break;
    case 'buzz': // something went wrong: a soft falling "uh-oh", clearly not the take-off sound
      note(392, 0, 0.22, 'triangle', 0.16); note(311, 0.2, 0.4, 'triangle', 0.16);
      break;
    case 'alarm': // equipment warning (the scanner reboots): three short beeps, like a machine alarm
      for (let i = 0; i < 3; i++) { note(1046, i * 0.2, 0.12, 'square', 0.07); note(1046, i * 0.2, 0.12, 'sine', 0.08); }
      break;
    case 'jingle': // a sleigh lands again: a few soft shakes as the team settles
      sleighBells(0, 3, 0.6, 0.3);
      break;
    case 'throw': // a snowball leaves the hand: a quick airy swish
      hiss(0, 0.22, 900, 0.07, 0.7, 2600);
      break;
    case 'poof': // and lands: a soft, muffled thump of snow
      hiss(0, 0.18, 380, 0.2, 0.6, 160);
      hiss(0.01, 0.12, 2200, 0.04, 1);
      break;
    case 'blip':
      note(880, 0, 0.08, 'square', 0.06); note(660, 0.09, 0.1, 'square', 0.06);
      break;
    case 'whoosh':
      [523, 659, 784].forEach((f, i) => note(f, i * 0.12, 0.3, 'sine', 0.1));
      break;
    case 'elf': // a giggle: quick high notes up and down
      [1760, 2093, 1760, 2349].forEach((f, i) => note(f, i * 0.06, 0.08, 'sine', 0.08));
      break;
    case 'click':
      note(1200, 0, 0.04, 'triangle', 0.08);
      break;
  }
}

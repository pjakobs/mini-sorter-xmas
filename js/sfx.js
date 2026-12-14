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
 * A machine tone gliding from f0 to f1 (motors spinning down or up), low-passed so it hums
 * @param {number} f0 @param {number} f1 @param {number} at @param {number} len @param {number} vol
 */
function sweep(f0, f1, at, len, vol) {
  if (!ac || muted) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + len);
  f.type = 'lowpass'; f.frequency.value = 700;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.08);
  g.gain.setValueAtTime(vol, t + len * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(f).connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}

/** Sleigh bells: a few quick shakes of high, bright jingles @param {number} at @param {number} shakes */
function sleighBells(at, shakes) {
  for (let k = 0; k < shakes; k++) {
    const t = at + k * 0.085 + Math.random() * 0.015;
    hiss(t, 0.14, 7500 + Math.random() * 1500, 0.22, 6);
    hiss(t + 0.01, 0.1, 5200 + Math.random() * 800, 0.12, 8);
  }
}

/** @param {'bells' | 'buzz' | 'blip' | 'whoosh' | 'fanfare' | 'click' | 'elf' | 'alarm' | 'throw' | 'poof' | 'rattle' | 'jam' | 'clunk' | 'whir' | 'pop' | 'boing' | 'whistle' | 'bang'} name */
export function play(name) {
  if (!ac || muted) return;
  if (!['click', 'throw', 'poof', 'rattle', 'clunk'].includes(name)) duck(name === 'fanfare' ? 1.2 : 0.8);
  switch (name) {
    case 'bells': // a sleigh takes off: sleigh bells, a swoosh up and a cheerful rising C major
      sleighBells(0, 5);
      hiss(0.05, 0.7, 500, 0.08, 0.8, 3000);
      [1047, 1319, 1568, 2093].forEach((f, i) => note(f, 0.12 + i * 0.075, 0.45, 'sine', 0.1));
      break;
    case 'fanfare': // full sleigh or end of shift: bells, then a longer major arpeggio that lands on a chord
      sleighBells(0, 7);
      hiss(0.05, 0.8, 500, 0.08, 0.8, 3500);
      [784, 988, 1175, 1568].forEach((f, i) => note(f, 0.1 + i * 0.09, 0.9, 'triangle', 0.11));
      [1568, 1976, 2349].forEach(f => note(f, 0.5, 0.9, 'sine', 0.05));
      break;
    case 'buzz': // something went wrong: a soft falling "uh-oh", clearly not the take-off sound
      note(392, 0, 0.22, 'triangle', 0.16); note(311, 0.2, 0.4, 'triangle', 0.16);
      break;
    case 'alarm': // equipment warning (the scanner reboots): three short beeps, like a machine alarm
      for (let i = 0; i < 3; i++) { note(1046, i * 0.2, 0.12, 'square', 0.07); note(1046, i * 0.2, 0.12, 'sine', 0.08); }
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
    case 'rattle': // a tray about to jam: a dry metal clatter
      for (let i = 0; i < 9; i++) hiss(i * 0.075 + Math.random() * 0.02, 0.05, 1800 + Math.random() * 900, 0.09, 4);
      break;
    case 'jam': // the loop grinds to a halt: a clank, then the motors spin down
      hiss(0, 0.25, 420, 0.3, 1.5, 200); note(98, 0, 0.3, 'triangle', 0.2);
      sweep(140, 32, 0.05, 1.1, 0.09);
      for (let i = 0; i < 3; i++) { note(784, 0.9 + i * 0.22, 0.14, 'square', 0.06); note(784, 0.9 + i * 0.22, 0.14, 'sine', 0.07); }
      break;
    case 'clunk': // a snowball hits the jammed tray: a dull metal knock
      note(140, 0, 0.18, 'triangle', 0.22); hiss(0, 0.1, 900, 0.12, 2);
      break;
    case 'pop': // the candy cane flies out
      hiss(0, 0.12, 1500, 0.15, 1, 4000); [1319, 1760, 2637].forEach((f, i) => note(f, 0.05 + i * 0.05, 0.2, 'sine', 0.08));
      break;
    case 'boing': // a present pops open and a toy springs up
      sweep(220, 880, 0, 0.18, 0.05); note(1568, 0.12, 0.25, 'sine', 0.07); note(2093, 0.2, 0.3, 'sine', 0.05);
      break;
    case 'whistle': // a confetti firework going up
      sweep(500, 1800, 0, 0.5, 0.025); hiss(0, 0.5, 3000, 0.04, 1);
      break;
    case 'bang': // and bursting: a soft pop with crackles, not too loud
      hiss(0, 0.35, 700, 0.22, 1.2, 300); note(80, 0, 0.25, 'sine', 0.18);
      for (let i = 0; i < 10; i++) hiss(0.15 + Math.random() * 0.5, 0.03, 4000 + Math.random() * 3000, 0.05, 3);
      break;
    case 'whir': // the loop spins back up
      sweep(32, 150, 0.1, 1.0, 0.07); [523, 784].forEach((f, i) => note(f, 0.2 + i * 0.15, 0.25, 'sine', 0.07));
      break;
  }
}

// Background music, synthesised with Web Audio (no audio files): a snowy-night ambience of slow
// warm chords, sparse chimes and distant sleigh bells, through a room reverb. It works on any
// AudioContext, including an OfflineAudioContext; sfx.js plays it quietly under the effects.

/** Note name to frequency: 'C5', 'F#4', 'Bb3' @param {string} n */
export function hz(n) {
  const m = /^([A-G])([#b]?)(\d)$/.exec(n);
  if (!m) throw new Error('Bad note ' + n);
  const semi = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] ?? 0;
  const k = semi + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return 440 * Math.pow(2, (k - 69) / 12);
}

/**
 * The music's output: a gentle low-pass and a synthetic room reverb (noise with a decaying tail)
 * @param {BaseAudioContext} ac
 * @param {AudioNode} dest
 */
export function room(ac, dest) {
  const input = ac.createGain();
  const tone = ac.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = 5000;
  const verb = ac.createConvolver();
  const len = Math.floor(ac.sampleRate * 3.2), ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  verb.buffer = ir;
  const dry = ac.createGain(), wet = ac.createGain();
  dry.gain.value = 0.75; wet.gain.value = 0.32;
  input.connect(tone);
  tone.connect(dry).connect(dest);
  tone.connect(verb).connect(wet).connect(dest);
  return input;
}

/**
 * A pad: three slightly detuned saws through a soft low-pass, slow attack and release
 * @param {BaseAudioContext} ac @param {AudioNode} out @param {number} f @param {number} t @param {number} len @param {number} vol
 */
function pad(ac, out, f, t, len, vol) {
  const g = ac.createGain(), lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(1.2, len * 0.4));
  g.gain.setValueAtTime(vol, t + len * 0.7);
  g.gain.linearRampToValueAtTime(0, t + len + 1.2);
  lp.connect(g).connect(out);
  for (const det of [-7, 0, 6]) {
    const o = ac.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    o.connect(lp);
    o.start(t); o.stop(t + len + 1.3);
  }
}

/**
 * (unused for now) A soft, rounded lead (sine and a little triangle), breathy attack and a gentle late vibrato
 * @param {BaseAudioContext} ac @param {AudioNode} out @param {number} f @param {number} t @param {number} len @param {number} vol
 */
export function flute(ac, out, f, t, len, vol) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.06);
  g.gain.setValueAtTime(vol * 0.85, t + Math.max(0.07, len - 0.08));
  g.gain.linearRampToValueAtTime(0, t + len + 0.12);
  g.connect(out);
  const vib = ac.createOscillator(), vibAmt = ac.createGain();
  vib.frequency.value = 5;
  vibAmt.gain.setValueAtTime(0, t);
  vibAmt.gain.linearRampToValueAtTime(len > 0.5 ? 6 : 0, t + Math.min(len, 0.6));
  vib.connect(vibAmt);
  for (const [type, amp] of /** @type {[OscillatorType, number][]} */ ([['sine', 1], ['triangle', 0.25]])) {
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = type; o.frequency.value = f; og.gain.value = amp;
    vibAmt.connect(o.detune);
    o.connect(og).connect(g);
    o.start(t); o.stop(t + len + 0.2);
  }
  vib.start(t); vib.stop(t + len + 0.2);
}

/**
 * A celesta-like chime: sine with a quiet bell partial, medium decay
 * @param {BaseAudioContext} ac @param {AudioNode} out @param {number} f @param {number} t @param {number} vol
 */
function chime(ac, out, f, t, vol) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
  g.connect(out);
  for (const [mul, amp] of [[1, 1], [4, 0.08]]) {
    const o = ac.createOscillator(), og = ac.createGain();
    o.frequency.value = f * mul; og.gain.value = amp;
    o.connect(og).connect(g);
    o.start(t); o.stop(t + 2.3);
  }
}

/** @type {WeakMap<BaseAudioContext, AudioBuffer>} */
const noiseFor = new WeakMap();
/** Distant sleigh bells: a few soft shakes @param {BaseAudioContext} ac @param {AudioNode} out @param {number} t @param {number} vol */
function bells(ac, out, t, vol) {
  let buf = noiseFor.get(ac);
  if (!buf) {
    buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseFor.set(ac, buf);
  }
  for (let k = 0; k < 6; k++) {
    const tk = t + k * 0.11 + Math.random() * 0.02, v = vol * (1 - k / 7);
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf;
    f.type = 'bandpass'; f.frequency.value = 6500 + Math.random() * 1500; f.Q.value = 7;
    g.gain.setValueAtTime(0.0001, tk);
    g.gain.exponentialRampToValueAtTime(v, tk + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, tk + 0.16);
    src.connect(f).connect(g).connect(out);
    src.start(tk, Math.random() * 0.5); src.stop(tk + 0.2);
  }
}

/** Seeded random, so the ambience is the same each time @param {number} seed */
function rnd(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Cmaj9 – Am7 – Fmaj7 – G6sus: warm, a little wistful, never resolving hard
const AMBIENT_CHORDS = [
  ['C3', 'G3', 'B3', 'D4', 'E4'], ['A2', 'G3', 'C4', 'E4'], ['F2', 'A3', 'C4', 'E4'], ['G2', 'D4', 'E4', 'A4'],
];
const PENTA = ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6'];

/**
 * Snowy-night ambience from t for `secs` seconds: a chord every `chordSecs`, a chime or two per
 * chord, and now and then distant sleigh bells
 * @param {BaseAudioContext} ac @param {AudioNode} out @param {number} t @param {number} secs
 */
export function ambient(ac, out, t, secs, chordSecs = 4.8, seed = 7) {
  const r = rnd(seed);
  for (let i = 0; t + i * chordSecs < t + secs; i++) {
    const t0 = t + i * chordSecs, ch = AMBIENT_CHORDS[i % AMBIENT_CHORDS.length];
    pad(ac, out, hz(ch[0]), t0, chordSecs, 0.05);
    for (const n of ch.slice(1)) pad(ac, out, hz(n), t0, chordSecs, 0.028);
    const n = 1 + Math.floor(r() * 2.5);
    for (let k = 0; k < n; k++) chime(ac, out, hz(PENTA[Math.floor(r() * PENTA.length)]), t0 + 0.6 + r() * (chordSecs - 1.2), 0.05 + r() * 0.03);
    if (i % 3 === 1) bells(ac, out, t0 + 1 + r() * 2, 0.035);
  }
  return t + secs;
}

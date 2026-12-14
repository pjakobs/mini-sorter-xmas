// A screenshot of the game, to check a visual change without playing:
//
//   npm run shot                                   the start card
//   npm run shot -- --at 20                        20 seconds into a shift (the shift starts at once)
//   npm run shot -- --at 60 --out mid.png          another file name
//   npm run shot -- --size 1280x720                a smaller window
//   npm run shot -- --page "index.html?seed=42"    any page of the project
//
// --at fast-forwards the shift with nobody at the console, so it takes a few seconds, not a minute.
// The leaderboard isn't served locally, so it shows as unavailable.
import { skip, startServer, stopServer, screenshot } from '../tests/browser.js';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name, /** @type {string} */ def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const at = Number(opt('at', '0'));
// ?t= fast-forwards the shift (see js/main.js), so the picture shows that moment exactly
const page = opt('page', at > 0 ? `index.html?go&seed=20261224&t=${at}` : 'index.html?seed=20261224');
const out = opt('out', 'screenshot.png');
const [w, h] = opt('size', '1440x900').split('x').map(Number);

if (skip) {
  console.error(skip);
  process.exit(1);
}
await startServer();
try {
  // Time for loading Three.js, fast-forwarding and the first frames
  await screenshot(page, out, 4000, [w, h]);
  console.log('Saved ' + out);
} finally {
  await stopServer();
}

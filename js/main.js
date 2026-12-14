// Startup and the animation loop.
import { renderer, scene, camera, controls, resize, updateDecor } from './scene.js';
import { step } from './simulation.js';
import { initUI, refreshUI, tickGame, updateMarkers, isPaused } from './ui.js';

window.addEventListener('resize', resize);
resize();
initUI();

// For screenshots and checks (npm run shot -- --at 40): ?go&t=40 plays the first 40 seconds at once,
// with nobody at the console, before the first frame. Players never see this.
const skipTo = Number(new URLSearchParams(location.search).get('t'));
if (skipTo > 0) {
  for (let i = 0; i < skipTo * 60; i++) { step(1 / 60); tickGame(1 / 60); updateMarkers(1 / 60); }
  refreshUI();
}

let last = performance.now(), uiTimer = 0;
/** @param {number} now */
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!isPaused()) { // the leaderboard card pauses the shift
    step(dt);
    tickGame(dt);
  }
  updateMarkers(dt);
  updateDecor(dt);
  uiTimer += dt;
  if (uiTimer > 0.15) { uiTimer = 0; refreshUI(); }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
Object.assign(window, { sorterStarted: true }); // read by index.html's start-up check

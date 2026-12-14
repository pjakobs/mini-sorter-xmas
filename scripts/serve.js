// Serves the game locally, to play it: npm run serve, then open http://127.0.0.1:8000
// (the leaderboard needs the Vercel server functions, so it shows as unavailable here)
import { serveOn } from '../tests/browser.js';

const port = Number(process.env.PORT) || 8000;
await serveOn(port);
console.log(`North Pole Sort Centre: http://127.0.0.1:${port}  (Ctrl+C to stop)`);

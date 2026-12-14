# North Pole Sort Centre

A three-minute Christmas game on top of the Mini Loop Sorter, a 3D tilt-tray loop sorter that runs in the browser (Three.js).

It is 18:00 on Christmas Eve and the sleighs leave at midnight. Presents arrive faster and faster; the robot arm puts them on the infeed, which weighs, scans and measures them, and the loop tips each one into its sleigh. You run the console:

- **Left and right, as on screen.** The red sleigh on the left takes the Americas all evening. The green sleigh on the right takes Europe until 22:00, then switches to Asia & Oceania. Anything not on its last sleigh misses Christmas. The console shows the sleighs side by side in the same order, named by where they go.
- **Dispatch the sleighs** (`A` left, `D` right). Each holds 9 presents; a full one earns a bonus. While a sleigh is full or away delivering (6 s), its presents go round again.
- **Code the no-reads** (`←` / `→`). Cocoa on a label means the scanner can't read it; it goes round until you send it left or right from the coding desk. You get the city, so you need to know your geography.
- **Choose a speed** (slider or `↑` / `↓`). A faster sorter moves presents sooner but blurs more labels.
- **Engineer view** (`E` or 🔧): the panel with the scale, scanner and light-grid readings; while it is open, clicking a present shows that present's readings. Hidden by default, so the screen stays a game screen.
- **Keep your streak.** Right presents in a row count double from the 5th and triple from the 12th. A wrong sleigh, a missed present or one that goes round again breaks it.
- **Express presents** (gold, ⚡) score triple if their sleigh leaves within 45 s of their arrival: dispatch early, or wait for a full sleigh?
- **Incidents:** the scanner reboots three times (every label a no-read for 10 s) and there is a rush of last-minute shoppers before Europe's last sleigh.
- **The elf** shows up three times, riding a present on the loop. Click it within 9 s (it hops when it is about to leave) for a bonus; missing it costs nothing.
- Coal for the naughty list and the odd pony go to the dump chute by themselves.
- Two presents a shift are double reads: Grandma and Grandpa both put a label on them (an Americas city and one for the region the right-hand sleigh serves). The scanner can't choose, so they go to the coding desk, and either sleigh counts as right.

The start card only shows the goal and the keys. The game explains the rest where it happens rather than in messages: a short label rides along with coal, ponies, double reads and the elf; the sleigh cards count down express presents and turn gold when full; the streak badge flashes red when a streak breaks. A sleigh's chute takes 9 presents; when it's full (a blinking FULL plate over the chute) or the sleigh is away (AWAY), its presents go round again, and the sleigh card counts them ("↻ 2 going round"). The first one gets a label saying why. Only five messages appear in a good shift: the first no-read, the first sleigh leaving, the first streak, the 21:40 warning and the 22:00 last call. Messages stay long enough to read (about 15 characters a second) and wait while the game is paused.

Points: delivered +10 (express +20 more), full sleigh +20, elf +15, wrong sleigh −20, missed −10, each lap −1, and the streak multiplier on top.

**Every shift is different, but just as hard.** Each shift has exactly the same ingredients: the same arrival times (including the rush), the same number of presents per region, express presents, coal, ponies and double reads, the same number of no-reads at any speed, and the same incidents in the same time windows. What differs each time you press Start is the order: which present comes when, its city, which ones are express or unreadable, and the exact moments of the reboots and elves. So a shift can't be learned by heart, but the best possible score is the same for everyone.

**Speed bonus.** Speeding up the belt brings more unreadable labels, but also more points: your average belt speed over the whole shift multiplies what you earned, from ×1 at the default 2.4 m/s up to ×1.5 at 4.5 m/s (mistakes aren't multiplied). The speed panel shows your average and the multiplier as you play. The leaderboard server checks the bonus too.

**The last hour is the hardest.** A scanner reboot at about 22:15, then "Last-minute panic!": a second rush from 22:36 until the sack closes at 23:12, with the second tray jam in the middle of it and the last elf right after.

**Tray jams.** Twice a shift an elf wedges a candy cane in a tray somewhere on the loop. The tray glows orange, rattles and smokes for 2 seconds: one snowball then knocks the cane out before anything happens, but the tray is still moving and snowballs don't steer, so you have to aim ahead of it. Snowballs need half a second to reload, and only a hit on the cane counts. Otherwise the loop grinds to a halt (red beacon, flickering lights, a banner that stays up). The clock keeps running and the infeed belt fills up. Three snowballs on the tray (click it, or `R`) work the cane loose (it tilts, wobbles, then pops out) and the loop spins back up; nobody coming means the elves free it after 12 seconds. The end card shows how fast you fixed them. No points of their own: the lost time is the cost (`js/jam.js`).

**Achievements.** Five badges, one for each thing the game is about: 🏷️ Sharp eyes (code every no-read right, none going round first), 🎯 Right first time (no wrong sleigh, at least 40 delivered), 🎁 Nobody forgotten (nothing misses Christmas), ⚡ Express service (all 8 express on time) and 🧝 Elf hunter (all 3 elves). The end card shows them; the browser remembers which ones you have, and the ones from this shift go into the share line. They don't change the score (`js/achievements.js`).

**Leaderboard.** That makes one leaderboard for everyone fair. At the end of a shift you put your score on it with a name (remembered in the browser; asked once). The end card shows the top 10 and where you stand; the start card shows the current leader. You can open the leaderboard any time from the start card, the 🏆 button or `L`; during a shift that pauses it. `Space` and `Esc` do the same as a pause key (press again to continue), and switching to another tab pauses the shift too. While paused the sorter is blurred, so a pause can't be used to read labels ahead. Each player counts with their best score. The server checks every score against what a shift is made of (counts that can't happen, points that don't add up) before saving it. Names are visible to anyone with the link. The end card also has a line to paste in the team chat, including your rank. `?seed=24` replays one particular shift (for testing); `?go` starts straight away (Play again uses it).

## Run

The page uses JavaScript modules, which browsers don't load from a file opened directly, so serve the folder:

```sh
npm run serve      # or: npx serve, python3 -m http.server
```

Then open http://127.0.0.1:8000 (or the address it prints). It needs an internet connection to load Three.js from a CDN. There is no build step. Locally the leaderboard isn't there (it needs the server function on Vercel); the game says so and works without it.

## Deploy

The repository is linked to the Vercel project `mini-sorter-xmas`: every push to `main` deploys to https://mini-sorter-xmas.vercel.app. Scores are kept in the Vercel Blob store `mini-sorter-xmas-scores`, one small file per score (`scores/all/…`); Vercel sets `BLOB_READ_WRITE_TOKEN` for the server function.

## Test

```sh
npm test
```

Run `npm install` once first: it installs TypeScript and the type definitions for Three.js and Node,
which are only used for checking. Needs Node 22 or newer.

`npm test` first type-checks all the JavaScript (`npm run typecheck` does only that), then runs the tests:

- The type check uses the JSDoc type comments in the code and the settings in `tsconfig.json`
  (`checkJs`, `strict`). Nothing is compiled: the browser and Vercel serve the `.js` files as they are.
- `tests/board.test.js` checks the leaderboard's server logic (validating scores, ranking players, saving and reading back) with an in-memory store.
- `tests/layout.test.js` checks the loop geometry and `tests/wave.test.js` the game rules (clock, routes, points and streaks, that every shift has the same ingredients, incidents), both in Node.
- `tests/sim.test.js` runs sorter scenarios from `tests/sim.html` in headless Chrome: parcels pass all three infeed stations and reach the right chute, a closed chute makes parcels go round again, a full bin stops taking parcels, and nothing moves onto the loop when the sorter is stopped.
- `tests/game.test.js` plays whole shifts in `tests/game.html` with a scripted player: a careful one, nobody at the console, one who codes every no-read wrong, and one at top speed. It checks the score, that every present is accounted for, and that the leaderboard server accepts each real result.
- `tests/ui.test.js` loads the real page in `tests/ui.html` and plays it with the buttons and keys: start, speed, dispatch, the coding desk, the 22:00 switch and the end card.

The browser tests share `tests/browser.js`, which serves the project and runs Chrome. They need Chrome (set `CHROME_PATH` if it isn't in the usual place; without Chrome they are skipped) and an internet connection for Three.js.

GitHub runs `npm test` on every push and pull request (`.github/workflows/test.yml`).

Two tools for changes (they use the same headless Chrome):

- `npm run balance` lets the scripted players play whole shifts and prints their scores side by side (`-- --seeds 3` for three different shifts, `-- --only good,fast` for some players). Run it before and after a change to arrivals, timing or scoring.
- `npm run shot -- --at 40` saves `screenshot.png` of the game 40 seconds into a shift (`--out`, `--size 1280x720`, `--page` for others).

The game's rules and principles are in `docs/design.md`; notes for working on the code with Claude are in `CLAUDE.md`.

## Code

| File | What it holds |
| --- | --- |
| `index.html` | Page structure, the start and end cards, and the import map for Three.js |
| `style.css` | Styles for the console, panels and cards |
| `js/layout.js` | Dimensions and the loop's path (no Three.js, so it can be tested on its own) |
| `js/scene.js` | Renderer, camera, night lighting, snowy floor, shared materials; trees, snow and twinkling bulbs (`updateDecor`) |
| `js/state.js` | Settings shared by the console and the simulation |
| `js/wave.js` | The game's rules: clock, routes and departure times, points and streaks, no-read chance, what every shift is made of (`RECIPE`), and a shift's presents and incidents from a seed (no Three.js) |
| `js/game.js` | The shift: feeds the wave to the robot, reacts to the scanner and light grid, sleigh dispatch and cut-offs, incidents, the elf, score (`startShift`, `updateGame`, `dispatch`, `code`, `catchElf`, `gameState`, `onGame`) |
| `js/elf.js` | The elf: model, placing it on a present, sleigh or the robot, waving, hit test |
| `js/jam.js` | Tray jams as you see them: the candy cane, the orange glow, the beacon, hit test |
| `js/achievements.js` | The five achievements and what earns them |
| `js/surprise.js` | A snowball on a present: the lid pops off and a toy springs up (only for fun) |
| `js/fx.js` | Sparkle bursts (sleighs taking off, the elf, snowball splats), one reused particle pool |
| `js/snow.js` | Snowballs: click anywhere to throw one; it splats and leaves a patch that melts |
| `js/parcels.js` | Presents, coal and pony crates: size, weight, label and mesh; the parcel list |
| `js/sorter.js` | Loop frame and lights, trays, the two sleigh chutes and the dump chute, sleigh flights (`chuteInfo`, `takeBin`, `launchSleigh`, `setChuteSign`, `sortStats`) |
| `js/infeed.js` | Belt, merge belt, scale, label scanner, light grid and the merge onto a tray (`onInfeed` for station readings) |
| `js/robot.js` | Robot arm (with Santa hat) and pallet (`requestPick`, `robotStatus`) |
| `js/ui.js` | Game console, coding desk, present information panel, toasts, incident banners, floating points, no-read markers, clicking in the 3D view |
| `js/sfx.js` | Synthesised sounds (Web Audio) and the background music player; `M` mutes everything, 🎵 switches the music |
| `js/music.js` | The background ambience: slow chords, chimes and distant sleigh bells, with a room reverb |
| `js/simulation.js` | One simulation step, shared by the animation loop and the tests |
| `js/main.js` | Startup and the animation loop |
| `js/leaderboard.js` | The browser side of the leaderboard: player id and name, posting a score, fetching the ranking |
| `api/scores.js` | Server function `/api/scores` on Vercel: GET the ranking, POST a score (Vercel Blob) |
| `api/_board.js` | The leaderboard's logic: checking a score against what a shift is made of, the ranking, file names |
| `tests/` | `npm test` (not deployed; see `.vercelignore`) |
| `scripts/` | `npm run serve`, `balance` and `shot` (not deployed) |
| `docs/design.md` | The game's principles and rules |

Each module keeps its own data private and offers a few functions instead; the main ones are named above.
Only `settings` is shared directly. Parcel objects are passed between modules as plain records.

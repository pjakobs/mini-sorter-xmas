# CLAUDE.md

North Pole Sort Centre: a three-minute Christmas game on a 3D tilt-tray loop sorter, for
colleagues who work on real loop-sorter software. Plain JavaScript modules in the browser,
Three.js r0.128 from a CDN, no build step. Hosted on Vercel with a small leaderboard API.

- **What the game is and its rules:** `docs/design.md`. Read it before changing gameplay; it lists
  the principles a change must keep and what to update along with it.
- **Overview and map of the code:** `README.md` (the table under "Code").

## Commands

```sh
npm install                       # once: TypeScript and type definitions (checking only)
npm run serve                     # play it: http://127.0.0.1:8000 (leaderboard is off locally)
npm test                          # type check (tsc) + all tests; the browser tests need Chrome and internet
npm run typecheck                 # type check only
npm run balance                   # scripted players play whole shifts; prints scores side by side
npm run balance -- --seeds 3      # ... on three different shifts, with averages
npm run shot -- --at 40           # screenshot.png of the game 40 s into a shift (19:20)
```

Use `npm run balance` before and after any change to arrivals, timing, scoring or difficulty, and
`npm run shot` to look at a visual change. The scripted players code no-reads instantly, so humans
do worse than they do, especially at high speed.

## How Peter likes to work

- Peter (the owner) plays every change. Gameplay feel, difficulty and sound are his call; propose
  one clear recommendation (an alternative at most), not a long list of options.
- When he says "don't commit", leave the change uncommitted so he can try it with `npm run serve`;
  he says "commit" when he's happy.
- Commit messages: one plain sentence saying what changed for the player, e.g. "Jams take aim:
  only the cane counts, snowballs don't steer while the tray moves".
- Peter pushes (`git push`). Every push to `main` deploys to https://mini-sorter-xmas.vercel.app.
- Use the sorter's real terms (dump chute, not bunker; no-read; tray; induction). He works on
  real loop-sorter code; the in-jokes depend on getting the terms right.
- Synthesised sounds can't be checked by listening here: describe what a sound should be like and
  let him judge. Two attempts at realistic jingle bells were rejected; the music ambience in
  `js/music.js` was accepted ("background, not disturbing").

## Rules every change must keep (details in docs/design.md)

1. **Every shift is equally hard.** Shifts are random, but the ingredients are fixed (`RECIPE`,
   `ARRIVALS`, incident windows in `js/wave.js`). A change to arrivals, regions, incidents or
   scoring must keep that, and `tests/wave.test.js` checks it.
2. **The leaderboard server checks scores.** `api/_board.js` validates every posted score against
   `RECIPE` and recomputes the points with `totalPoints` from `js/wave.js`. A new score field or
   rule needs a check there and a test in `tests/board.test.js`. After a scoring change goes live,
   the leaderboard should be cleared (Vercel → Storage → mini-sorter-xmas-scores → Browser).
3. **Few messages.** About five per good shift. Explain things where they happen (a label riding
   along with a present, the sleigh card, the HUD) instead of adding a message.
4. **Keyboard first, left and right as on screen.** Left keys (`A`, `←`) are the left sleigh,
   right keys (`D`, `→`) the right one. The mouse is for snowballs and the occasional click.

## Traps

- **Sleigh keys are swapped against the screen:** internal sleigh `'B'` is the red Americas sleigh
  on the LEFT, `'A'` the green Europe / Asia & Oceania sleigh on the RIGHT. `D` dispatches `'A'`.
- Three.js is r0.128: no `Object3D.removeFromParent` (use `obj.parent?.remove(obj)`); check the
  r128 API before using newer features. Locally it loads from cdn.jsdelivr.net.
- `before(startServer)` in the browser tests passes a test context as the first argument, so
  `startServer` must take no parameters (`serveOn(port)` is the fixed-port variant).
- The fixed test shift is seed `20261224`; `?seed=` on any page replays a shift, `?go` starts at
  once, `?t=40` fast-forwards 40 s (for screenshots).
- The UI test plays one shift in order (start, dispatch, coding, pause, first jam, 22:00, second
  jam, end card), so a change in incident timing can move things the later steps wait for.
- `tsc` checks JSDoc types in `js`, `api`, `tests` and `scripts`; `npm test` fails on a type error.

# North Pole Sort Centre: game design

What the game is, the principles behind it, and the rules as they stand. Keep this up to date
when a rule changes; the numbers live in `js/wave.js` (the single source of truth) and are copied
here so they can be read at a glance.

## Who it is for

Colleagues who work on real tilt-tray loop-sorter software. Played solo, in the browser, in a
coffee break: one shift takes three minutes. It should feel like a game, not a simulator, and the
jokes come from their daily work (no-reads, laps, the dump chute, a tray fault stopping the loop).

## Principles

1. **Every shift is different, but equally hard.** Each shift is shuffled from a seed, but the
   ingredients are fixed: arrival times, presents per region, express presents, coal, ponies,
   double reads, the number of no-reads at any speed, and the incident windows. So the
   leaderboard compares like with like and a shift can't be learned by heart.
2. **Easy to start, room at the top.** A calm first minute (with a running start so something
   happens at once); the last hour is the hardest. Skill shows in daring (the speed bonus) and in
   holding it together under pressure.
3. **Few messages.** About five in a good shift. Explain things where they happen: a short label
   that rides along with a present or the elf, the sleigh cards, the HUD badge, a banner for
   incidents. Messages stay long enough to read and wait while paused.
4. **Keyboard first.** Eyes stay on the sorter. Left and right as on screen. The mouse throws
   snowballs (elf, jams) and can pick a no-read by clicking its red tag.
5. **Real sorter behaviour, Christmas skin.** Full or closed chutes send presents round again,
   no-reads need coding, out-of-gauge items go to the dump chute.

## A shift

18:00 to midnight in 180 seconds (2 game minutes per second). The sack closes at 23:12 (t = 156 s).

| Sleigh | Where on screen | Key (dispatch / code) | Route |
| --- | --- | --- | --- |
| Americas (red, internal `'B'`) | left | `A` / `←` | the Americas, leaves at midnight |
| Europe (green, internal `'A'`) | right | `D` / `→` | Europe until 22:00, then Asia & Oceania until midnight |

- A sleigh holds 9 presents (`CAP`). When it's full or away (6 s), its chute refuses presents and
  they go round again (FULL / AWAY plate over the chute, "↻ going round" on its card).
- Presents not on their region's last sleigh miss Christmas.
- No-reads go to the coding desk; the player codes them left or right. The chance grows with belt
  speed (`noReadChance`), but per shift the number is fixed by the recipe.
- Coal (naughty list) and ponies (out of gauge) go to the dump chute by themselves.
- Double reads have two labels (Americas plus the right-hand sleigh's region); either sleigh is right.

### What every shift is made of (`RECIPE`)

88 arrivals: 82 presents (21 Europe, 15 Asia & Oceania, 46 Americas), 4 coal, 2 ponies;
8 express presents and 2 double reads among the presents; 6 presents already in the sack at 18:00.

### Incident timeline (`makeIncidents`)

Windows are fixed; the exact moment within a window is random per shift.

| t (s) | Clock | What |
| --- | --- | --- |
| 15–21 | 18:30–18:42 | Elf 1 rides a present (9 s to hit it) |
| 31–33 | 19:02–19:06 | Tray jam 1 |
| 52–60 | 19:44–20:00 | Scanner reboot 1 (every label a no-read for 10 s) |
| 76–90 | 20:32–21:00 | Rush (arrivals ×2.2) |
| 96–104 | 21:12–21:28 | Elf 2 |
| 100 | 21:40 | Warning: Europe's last sleigh in 20 minutes |
| 113–116 | 21:46–21:52 | Scanner reboot 2 |
| 120 | 22:00 | Europe's last sleigh; the right sleigh switches to Asia & Oceania |
| 126–128 | 22:12–22:16 | Scanner reboot 3 |
| 138–156 | 22:36–23:12 | Late rush, "Last-minute panic!" (arrivals ×2.2) |
| 140–142 | 22:40–22:44 | Tray jam 2, in the late rush |
| 150–154 | 23:00–23:08 | Elf 3 |
| 156 | 23:12 | Last arrival |
| 180 | 24:00 | Last sleighs; end card |

### Snowballs on presents (`js/surprise.js`)

A snowball on a wrapped present pops its lid off: a teddy bear, rubber duck or toy car springs up
with confetti, then ducks back in and the lid shuts. The first one opened always fires a confetti
firework high into the air, so everyone discovers it; after that about one in four does. Only for fun: no points, and the present is
sorted as usual. The first hit is on purpose without a penalty, because missed throws at jams and the elf
often land on presents. An opened present keeps a crooked lid and no bow; a second hit, any time
later, breaks it (a deliberate choice, never an accident): it turns into a DAMAGED box, goes to
the dump chute, counts as missed (−10, so the server check is unchanged) and breaks the streak.
Only on the belt or the loop. The end card lists broken presents.

### Tray jams (`js/jam.js`, `runJam` in `js/game.js`)

A random empty tray glows orange, rattles and smokes for 2 s (`JAM_WARN`): one snowball on the
cane prevents the jam. Snowballs don't steer, so the moving tray needs aiming ahead. Otherwise the
loop stops (the infeed belt keeps running) until 3 snowballs (`JAM_HITS`) free it, or the elves do
after 12 s (`JAM_MAX`). Snowballs reload in 0.5 s. No points of their own: lost time is the cost.

## Scoring (`SCORE`, `totalPoints`)

| | Points |
| --- | --- |
| Present delivered | +10 |
| Express present on time (sleigh leaves within 45 s) | +20 more |
| Full sleigh | +20 |
| Elf hit | +15 |
| Wrong sleigh | −20 |
| Missed Christmas | −10 |
| Each lap (a present going round again) | −1 |

- **Streak:** right presents in a row count ×2 from the 5th and ×3 from the 12th (the extra is
  `streakBonus`). A wrong sleigh, a missed present or a lap breaks it.
- **Speed bonus:** the average belt speed over the whole shift multiplies what was earned (not the
  mistakes): ×1 at 2.4 m/s (the default) up to ×1.5 at 4.5 m/s (`SPEED_BONUS`).
- **Achievements** (`js/achievements.js`) don't change the score: Sharp eyes, Right first time,
  Nobody forgotten, Express service, Elf hunter.

## Messages (the budget)

A good shift shows five: the first no-read, the first sleigh leaving, the first streak, the 21:40
warning, and the combined 22:00 message. Plus one whenever a sleigh leaves with a present on the
wrong sleigh. Everything else is a label, a card or a banner.

## When you change…

- **Arrivals, regions, incident windows:** keep the recipe fixed per shift; update `RECIPE`-based
  tests in `tests/wave.test.js`; run `npm run balance -- --seeds 3` before and after; check the
  UI test still reaches its steps (it plays one shift in order).
- **Scoring:** change `SCORE` / `totalPoints` in `js/wave.js` only; add a check in
  `api/_board.js` `validate` and a test in `tests/board.test.js`; clear the leaderboard after deploy.
- **A new thing to explain:** prefer a label (`emit({ float: { label: true, follow } })`) or a card
  over a message (`msg`). Use a first-time-only tip (`tip(key, …)`) when a message is really needed.
- **Anything visual:** `npm run shot -- --at <seconds>` and look at it; check a short window too
  (`--size 1440x720`), since the left panel scrolls when it runs out of height.

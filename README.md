# FOREmat

**FOREmat** is a mobile-first scoring app for golf societies, groups and golf trips. Every score. Every format. Players join with a short code such as `PAR-482`, pick their fourball, and enter gross scores. The Organiser handles handicaps, slope, allowances and the weekly format.

UK English throughout: Organiser, Fourball, Handicap, Stableford.

## What it does

- Weekly Format Feeder: paste a plain-English society format and confirm the live “How this round will score” preview.
- Organiser controls for handicap allowance on every format, plus minimum drives per player on Shambles and Scramble.
- Formats: Stableford, Pairs betterball Stableford, Fourball best 2 Stableford, Shambles, Vegas Pairs, Texas Scramble, Waltz / Cha-Cha-Cha, Yellow Ball, Multiplier, 6-6-6, Strokeplay / Medal, plus par-3 all-count rules.
- WHS handicaps from Handicap Index, Slope Rating and Course Rating, with shots by Stroke Index.
- Live multi-group leaderboards with closing-holes blackout (default after hole 15), enforced on the server.
- Demo trip: two rounds, five fourballs, Shambles then Vegas Pairs.
- Society section: create a society, keep a persistent member roster, and view a full-year Season Leaderboard. Demo society `SOC-2026` (Admin PIN `1357`) is pre-seeded with Paphos rounds across 2025 and 2026.
- Built-in society: **The Wednesday Fiddle** (`TWF-2026`, Admin PIN `1357`) is upserted on startup with 46 members and the 2026 Order of Merit (Best 15 to count). If that society already exists, startup leaves handicaps, roster edits, removals and played rounds untouched.
- Pre-round setup: creating a Society or Home round saves the format, course, tee, allowance, drives and blackout in one pass. Organiser keeps those settings on one Save changes action, and Start the round saves any pending edits automatically. Allocate players into fourballs from the society roster, trip list or a guest, then start scoring at the first tee. Tee can also be changed later from Organiser or the Handicap tab.
- Fourball amendments: drop, substitute, move or swap players, fill a gap with a Ghost, and keep society roster members even when they leave the round. If scores already exist, the Organiser confirms before a scored player is dropped.
- Course pickers currently list the four Cyprus courses only: Secret Valley, Elea Estate, Aphrodite Hills and Minthis. Built-in courses still sync on startup, and existing rounds such as the `PAR-482` demo trip keep their stored course cards.

## Local development

```bash
npm install
npm run dev
```

The API listens on port 3000. The Vite client runs on port 5173 and proxies `/api`.

If `DATABASE_PATH` is not set, SQLite is stored at `./data/foremat.db`.

```bash
npm test
npm run build
npm start
```

Production serves the built frontend and the API from the same Node process on `0.0.0.0` and `PORT` (default 3000).

## Deploy on Render

1. Push this repository to GitHub.
2. In Render, choose **New > Blueprint** and select the repo.
3. Render reads `render.yaml` and creates one Web Service (Node 22) with:
   - `buildCommand`: `npm install && npm run build`
   - `startCommand`: `npm start`
   - `healthCheckPath`: `/api/health`
   - a persistent disk mounted at `/var/data`
   - `DATABASE_PATH=/var/data/foremat.db`
4. Open the service URL. Tap **Open The Wednesday Fiddle** (`TWF-2026`, Admin PIN `1357`) or **View 2026 season standings** for the demo society (`SOC-2026`, Admin PIN `1357`), or **Try the demo trip**. The demo trip join code is `PAR-482` and the Organiser PIN is `2468`.

The persistent disk keeps scores and events across deploys. Without the disk, Render’s filesystem is ephemeral.

## Scoring notes

- Course Handicap = `round(Handicap Index × (Slope / 113) + (Course Rating − Par))` using the selected tee’s Course Rating, Slope and Par
- Playing Handicap = `round(Course Handicap × allowance %)`. The Organiser can set that allowance on every format.
- Every round has a tee (White, Yellow, Red, and Black or Blue where the course has them). Changing the tee recalculates Course Handicap, Playing Handicap, shots and Stableford from that tee’s Slope, Course Rating and Par, and keeps existing hole scores.
- A player can play a different tee from the rest of the group. Their Course Handicap, Playing Handicap, hole pars and Stroke Indexes then follow that tee.
- Handicap Index can be amended on the Handicap tab, Organiser player list, and Society roster. A manual Playing Handicap override can be set per player per round, then reset to the calculated value. Hole scores stay unchanged and Stableford, pairs and leaderboards recalculate immediately.
- Texas Scramble keeps the WHS team split unless the Organiser overrides it with a flat allowance.
- Shambles and Scramble can set a minimum drives-per-player quota, including Off.
- Hole pars and Stroke Indexes come from the selected tee, including ladies’ cards where they differ
- Vegas Pairs combine each pair’s two hole scores low-digit-first (`4` and `5` = `45`). A birdie or eagle flips the opposing pair. Lowest cumulative total wins.
- Pairs betterball Stableford uses Pair 1 and Pair 2. Each pair keeps the better Stableford score on the hole. Highest pair total wins.
- Inside any fourball with three or four players, the Organiser or the players can tap **Select pairs** to set Pair 1 and Pair 2, and **Side comp** to choose Off, Pairs Match Play, Pairs Betterball Stableford or Pairs Combined Stableford. Pair formats keep official Pair 1 versus Pair 2 scoring. A side competition uses the same gross scores, stays on the fourball, and does not change the round or Season Leaderboard.
- Fourball best 2 Stableford counts the best two Stableford scores on each hole. Every player plays their own ball, with no drive picker.
- Shambles uses a live drive tracker (`3/3 ✓`) and highlights the best Stableford scores that count on each hole.

# UNTRODDEN

**Find the path nobody else took.** UNTRODDEN is a daily path-sum puzzle for the Reddit Game of the Day Hackathon.

## How to play

Drag a path across the 5×5 number grid from the start cell to the summit. Move up, down, left, or right without revisiting a cell. Add the numbers on your trail, including the start and summit: the sum must match the day's target exactly. Any valid trail clears the day, but the fewer players who find your trail, the higher your rarity score. The first player to find a trail is credited as its discoverer for the day.

**Development status:** The server stores one puzzle per UTC day and accepts one valid lock per signed-in player per day. At lock time, rarity is the percentage of other solvers who chose a different trail (100 for the day's first solver). A streak counts consecutive UTC days solved. Community stats are available once you lock a trail for that day. Daily Reddit posts carry their UTC date; older posts show a closed-day notice rather than another day's puzzle.

**Client:** The daily puzzle loads from `/api/today`. Drag a continuous trail, tap adjacent cells, or use Tab and Enter/Space. Select an earlier cell to retrace, or use Reset trail. Lock trail becomes available only for a valid solution; `/api/lock` confirms the result before showing your rarity, discoverer, streak and trail frequency. The community heatmap loads actual cell counts from `/api/stats`, with a separate retry if community data is unavailable. The server is the authority for scoring and the one-trail-per-day rule.

## Local development

Use Node.js 24.18.0 or later.

```sh
npm install
npm run build
npm run test:types
npm test
```

Run the build before the smoke test, which starts the compiled server and exercises the three screens from the compiled client. The built server is at `dist/server/index.cjs`; the client is at `dist/client/index.html`.

The server uses Reddit request metadata and Redis in production. Local route tests use in-memory storage and identities.

The Reddit app is registered as [`untrodden-puzzle`](https://developers.reddit.com/apps/untrodden-puzzle). Reddit login and private playtesting (`npm run dev -- r/untrodden_dev`) are left to the project owner. Do not publish this skeleton. The original icon and splash in `assets/` are placeholders.

Project code is MIT-licensed; the upstream React template notice is retained in [LICENSE.template](LICENSE.template).

https://github.com/user-attachments/assets/7e108454-e19e-4f8f-9902-5b450f94e0de

<div align="center">

# UNTRODDEN

<p><strong>Find the path nobody else took.</strong></p>

<p>A daily 5×5 path-sum puzzle that lives inside Reddit posts. One target, many valid trails — the rarer your trail, the higher your score.</p>

<p>
  <a href="https://www.reddit.com/r/untrodden_puzzle/"><img src="https://img.shields.io/badge/Play_Live-r%2Funtrodden__puzzle-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Play Live on Reddit" /></a>
  <a href="https://youtu.be/zx5oWTGJU9I"><img src="https://img.shields.io/badge/Demo-37s_Walkthrough-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="Demo Video" /></a>
  <a href="https://developers.reddit.com/apps/untrodden-puzzle"><img src="https://img.shields.io/badge/Devvit_App-untrodden--puzzle-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Devvit App" /></a>
</p>

<p>
  <a href="https://developers.reddit.com/docs"><img src="https://img.shields.io/badge/Devvit-0.15.4-FF4500?style=flat-square&logo=reddit&logoColor=white" alt="Devvit 0.15.4" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19.3" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 6.0" /></a>
  <a href="https://hono.dev/"><img src="https://img.shields.io/badge/Hono-4.13-E36002?style=flat-square" alt="Hono 4.13" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2ea043?style=flat-square" alt="License: MIT" /></a>
</p>

<p>
  <a href="#why-untrodden">Why UNTRODDEN</a> ·
  <a href="#how-to-play">How to Play</a> ·
  <a href="#what-makes-it-daily">What Makes It Daily</a> ·
  <a href="#live-links">Live Links</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#local-development">Local Development</a>
</p>

</div>

---

![UNTRODDEN result screen — rarity 100/100, discoverer, and community heatmap](docs/banner.png)

UNTRODDEN is a daily puzzle game for the **Reddit Game of the Day Hackathon**. Every day a new 5×5 grid of numbers appears in a Reddit post. Drag a path from **START** to **SUMMIT** so the numbers on your trail add up to the day's target exactly. Any valid trail clears the day — but the fewer players who find your trail, the higher your **rarity score**. The first player to find a trail is credited as its **discoverer** for the day.

> [!NOTE]
> The game runs natively inside Reddit posts via **Reddit Devvit** — no separate app, no install, no login beyond Reddit. The daily puzzle is deterministic (seeded by UTC date), so every player faces the same grid, and the server is the authority for scoring and the one-trail-per-day rule.

---

## Why UNTRODDEN

Most daily puzzles have one answer. UNTRODDEN has many — and that changes the game.

- **Rarity scoring, not just solving.** A correct trail is the entry ticket, not the finish line. Your score depends on how few other players took the same path, so the interesting decision is *which* trail to take, not just *whether* you can solve it. First solver of a trail scores 100.
- **Discoverer credit.** The first player to lock a trail is named on it for the day. It turns a solo puzzle into a race to find the path nobody else thought of.
- **A community heatmap.** After you lock, the heatmap shades each square by how many solvers crossed it, marks your own trail, and reports how many distinct paths were discovered — "The paths we take" as a shared picture of the day's thinking.
- **A real daily loop.** One trail per player per day, and a streak that counts consecutive UTC days solved. There is a reason to come back tomorrow.
- **Archive and practice.** Play past trails from the archive, or replay today's board after locking it with **Practice today**. Practice shows your path, sum, and time without changing your daily result, streak, community heatmap, or rank.
- **Daily rankings.** Rankings show the top ten eligible players and your own rank. Higher rarity comes first; faster times break ties. Trails that used a hint are not ranked.

| Capability | Typical daily puzzle (Wordle-style) | UNTRODDEN |
| :--- | :--- | :--- |
| **Valid solutions** | One answer per day | Many valid trails per day |
| **What scores** | Solved or not | **Rarity** — how few others took your trail |
| **Social layer** | Share a grid of squares | **Discoverer credit + community heatmap** |
| **Retention** | Streak only | **Streak + daily race for the rarest path** |
| **Where it lives** | A separate site or app | **Inside the Reddit post itself (Devvit)** |

---

## How to play

1. Open the day's post in r/untrodden_puzzle.
2. Drag (or tap) adjacent cells — up, down, left, or right — from **START** (top-left) to **SUMMIT** (bottom-right), without revisiting a cell.
3. The numbers on your trail must add up to the day's **target** exactly.
4. Tap **Lock trail**. Your rarity score, discoverer credit, streak, and trail frequency appear, along with the community heatmap.
5. Come back tomorrow — a new grid, a new target, a new race for the rarest path.

Keyboard support: Tab to move focus, Enter/Space to select a cell. Select an earlier cell to retrace, use **Undo** to remove the last step, or use **Reset trail** to clear the board.

The timer starts when you select your first cell. If you get stuck, one hint per UTC day can point to the next cell on a valid continuation. **Copy result** lets you share your result without giving away the path.

---

## What makes it daily

- **One puzzle per UTC day.** The grid and target are generated from a date seed, so the puzzle is identical for every player and changes at midnight UTC.
- **One lock per player per day.** The server enforces it — the client cannot lock twice.
- **Streaks count consecutive UTC days solved.** Miss a day and the streak resets to 1.
- **Countdown to the next trail.** The result and the completed daily landing screen show how long remains until midnight UTC.
- **A new post every day, automatically.** The app's scheduler posts the day's trail to the subreddit at 00:00 UTC (07:00 WIB). Moderators can also post it on demand from the subreddit menu ("Post today's trail").

---

## Live links

| Surface | URL | Purpose |
| :--- | :--- | :--- |
| **Play live** | [r/untrodden_puzzle](https://www.reddit.com/r/untrodden_puzzle/) | The public community — the current daily post is pinned there |
| **Demo video** | [youtu.be/zx5oWTGJU9I](https://youtu.be/zx5oWTGJU9I) | 37-second walkthrough: drag to the summit, rarity 100/100, heatmap |
| **Demo post (6 Dec 2026)** | [r/untrodden_puzzle — Daily Trail for 2026-12-06](https://www.reddit.com/r/untrodden_puzzle/comments/1ye93cr/untrodden_daily_trail_for_20261206/) | The submission demo post, featured in the video (dated — older posts show a closed-day notice) |
| **Devvit app** | [developers.reddit.com/apps/untrodden-puzzle](https://developers.reddit.com/apps/untrodden-puzzle) | The app listing (private — upload + playtest only, not published) |
| **Subreddit** | [r/untrodden_puzzle](https://www.reddit.com/r/untrodden_puzzle/) | The public demo community |

*Built for the Reddit Game of the Day Hackathon — $35,000 prize pool, Best Daily Game $15,000. Submissions close 9 Dec 2026, 09:00 WIB.*

---

## Architecture

A Hono server (TypeScript) behind a React client, running on Devvit with Redis as the store. The server is the authority for scoring and the one-trail-per-day rule; the client never decides a score.

```mermaid
flowchart LR
  UI["React client (daily, archive, practice, rankings)"] -->|GET /api/today| API["Hono server (/api/*)"]
  UI -->|POST /api/lock| API
  UI -->|GET /api/stats| API
  UI -->|GET /api/archive and /api/archive/:date| API
  UI -->|GET and POST /api/run| API
  UI -->|POST /api/hint| API
  UI -->|GET /api/leaderboard| API
  Share["Share endpoint (not called by the web client)"] -.->|POST /api/share| API
  Triggers["Reddit deletion events"] -->|POST /internal/triggers/on-post-delete| API
  Triggers -->|POST /internal/triggers/on-comment-delete| API
  API --> Redis["Redis — puzzles, locks, trails, streaks, timers, hints, rankings"]
  API --> Puzzle["Seeded generator (shared/puzzle.ts)"]
  Scheduler["Scheduler — daily-post cron 0 0 * * *"] -->|POST /internal/cron/daily-post| API
  Menu["Subreddit menu — Post today's trail"] -->|POST /internal/menu/post-today| API
  API --> Reddit["Reddit API — posts, comments"]
```

- **Deterministic puzzles.** `src/shared/puzzle.ts` generates the 5×5 grid from a date seed (`seededRandom(date)`); cell values are 1–9, START is (0,0), SUMMIT is (4,4), and the target is the sum along a seeded walk from START to SUMMIT — so a solution always exists.
- **Rarity.** `src/server/scoring.ts` — first solver of a trail scores 100; otherwise `round(100 × (totalSolves − pathCount) / (totalSolves − 1))`.
- **Streaks.** Consecutive UTC days solved; a missed day resets the count to 1.
- **Server authority.** Lock validation, rarity, discoverer, and the one-trail-per-day rule all run server-side (`src/server/api.ts`, `src/server/redis.ts`). Local route tests use in-memory storage and identities.
- **Daily posts.** The scheduler posts each day's trail at 00:00 UTC; a moderator menu item posts it on demand. Post and comment deletions are handled by triggers (`src/server/triggers.ts`).

### Project layout

```
src/
  shared/          puzzle generation, seeded RNG, shared types
  server/          Hono app, /api routes, Redis store, scheduler, menu, triggers
  client/          React app — App, Grid, result cards, archive, practice, rankings
devvit.json        app config (post entry, server entry, scheduler, menu)
assets/            icon.svg + splash.svg (placeholders)
tools/             dev tooling
```

---

## Local development

Use Node.js 24.18.0 or later.

```sh
npm install
npm run build
npm run test:types
npm test
```

Run the build before the smoke test, which starts the compiled server and exercises the screens from the compiled client. The built server is at `dist/server/index.cjs`; the client is at `dist/client/index.html`.

The server uses Reddit request metadata and Redis in production. Local route tests use in-memory storage and identities.

Reddit login and private playtesting (`npm run dev`) are left to the project owner. Do not publish this app.

---

## License

Project code is MIT-licensed; the upstream React template notice is retained in [LICENSE.template](LICENSE.template).

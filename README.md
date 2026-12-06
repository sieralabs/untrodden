# UNTRODDEN

**Find the path nobody else took.** UNTRODDEN is a daily path-sum puzzle for the Reddit Game of the Day Hackathon.

## How to play

Drag a path across the 5×5 number grid from the start cell to the summit. Move up, down, left, or right without revisiting a cell. Add the numbers on your trail, including the start and summit: the sum must match the day's target exactly. Any valid trail clears the day, but the fewer players who find your trail, the higher your rarity score. The first player to find a trail is credited as its discoverer for the day.

**Development status:** The client generates the same solvable puzzle for everyone on a given UTC date. Start the trail, drag over cells (or toggle them with the keyboard) and watch the running sum. “Preview result” still shows example rarity, discoverer, streak and heatmap data regardless of which cells you select. Server submission, scoring, posting and storage are not active.

## Local development

Use Node.js 24.18.0 or later.

```sh
npm install
npm run build
npm run test:types
npm test
```

Run the build before the smoke test, which starts the compiled server and exercises the three screens from the compiled client. The built server is at `dist/server/index.cjs`; the client is at `dist/client/index.html`.

The server stubs do not require Reddit request metadata. Routes that later use Reddit, Redis, or the Devvit request context will need the Devvit server adapter.

Reddit login and private playtesting (`npm run dev`) are left to the project owner. Do not publish this skeleton. The original icon and splash in `assets/` are placeholders.

Project code is MIT-licensed; the upstream React template notice is retained in [LICENSE.template](LICENSE.template).

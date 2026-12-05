# Tomare! 止まれ

**Stop the train on the mark.** A daily train-driving game for Reddit, built on Devvit Web.

Every day a new post brings a new run on Tokyo's Yamanote loop: 4 to 7 stations, the same for
everyone. You hold the brake lever, the train rolls into the platform, and you try to stop the
lead car's door exactly on the stop mark, on time, without throwing the passengers off their feet.
A run takes about two minutes. Tomorrow there's a new route, new weather and a new leaderboard.

Tomare (止まれ) means "stop!" in Japanese.

## How to play

1. Open today's post and tap **DEPART**.
2. Each stop starts at speed as you approach the platform. A board shows the station, its
   neighbours on the line and the conditions: rush hour, wet rails, an express entry, a hill,
   or a caution signal.
3. Drag the **brake lever** on the right edge of the screen. Its notches go from **N** (no
   brake) through **B1–B7** to **EB** (emergency). On a keyboard, **S / ↓** adds a notch,
   **W / ↑** releases one and **Space** pulls the emergency brake.
4. Stop with the lead car's door on the orange **stop mark**. The display shows the distance to
   the mark and your arrival time against the timetable.
5. Each stop is judged on three things:
   - **Distance:** how far the door stopped from the mark.
   - **Timing:** how early or late you arrived.
   - **Comfort:** smooth braking and a gentle final stop. A hard stop knocks the passengers
     over and costs you the comfort bonus.

| Result  | Distance from mark | Timing          | Stamp  |
|---------|--------------------|-----------------|--------|
| PERFECT | within 10 cm       | within ±2 s     | gold   |
| GREAT   | within 20 cm       | within ±4 s     | silver |
| GOOD    | within 75 cm       | up to 8 s late  | ink    |
| OK      | on the platform    | any             | none   |
| MISS    | overran the platform or stopped 5 m short | | |

Every GREAT or PERFECT raises your multiplier by one, up to **×5**. Anything less resets it to ×1.
Your run total is graded **S / A / B / C**.

### Tips
- Brake early and gently, then ease off (B3 → B1) as you creep onto the mark. Easing off is what
  keeps the passengers standing.
- The guide line at the top of the screen says where the current notch would stop the train.
- Wet rails: B6 and above lock the wheels and the train slides. Rush hour: a heavy train needs
  more distance to stop.

## The daily loop

- **One daily run per day.** Every stop of today's run counts once, in order. If you leave
  halfway, reopening the post resumes at your next stop. After that it's unlimited practice:
  retry any stop and chase your best.
- **A new post every day**, pinned to the top of the subreddit (yesterday's comes down), made
  automatically at midnight UTC with a seeded route that's the
  same for everyone. The day of the week sets the service:
  - **Weekdays** lean towards rush hour.
  - **Saturday** runs a rapid that stops at every other station, with express entries.
  - **Sunday** is a quiet six-stop run.
  - The weather changes from day to day, and some days put a caution signal before a stop.
- **Key days:** the launch and judging weeks run famous stretches by hand: Shibuya → Shinjuku,
  Tokyo → Ueno via Akihabara, Harajuku → Ikebukuro, a night run, and more.
- **Eki stamps:** every station has its own original stamp, collected in ink, silver and gold
  in your stamp book. Stamps can only be earned on the daily run.
- **Next step at the end:** the run card shows when the next train leaves and a JOIN button for
  the subreddit, so tomorrow's run turns up in your feed.
- **Streaks**, with one rest-day pass per week, so missing a single day doesn't reset you.

## Community: one railway, many drivers

- **Leaderboard** for each day, with your rank and grade.
- **Rival ghosts:** today's best drivers run beside you as ghost trains at every stop, and you
  race one again at your weakest stop straight from the run card.
- **The shared railway:** everyone's stops add up to today's on-time percentage and PERFECT
  count. The run card shows your part in it: how many of your stops were on time, and what your
  run did to the railway's punctuality.
- **Community goal:** if enough drivers land PERFECT stops today, tomorrow's run unlocks a
  bonus: a night run or an extra bonus stop.
- **Driver ranks as user flair:** Trainee → Driver → Senior Driver → Veteran → Master Driver,
  earned from completed runs, stops driven and gold stamps.
- **Spoiler-free scorecards:** SHARE posts your run as emoji squares (🟩 🟨 🟥) and distances,
  never station names. Each day's post has one pinned *Scorecards* comment from the app, and
  shared scorecards are replies to it, so the comments become a conversation about the run.
- **Shift report:** at midnight the app comments on yesterday's post with the day's highlights:
  on-time %, best driver, most golds and the longest overrun.
- **On shift now:** the splash shows live how many drivers have today's run open.
- **Devvit Journeys:** the daily run reports start (on your first brake), progress after each
  counted stop and completion, so Reddit's Games tab can show today's game as started or done
  and your streak there. Practice runs aren't reported.

## For moderators

These items are in the subreddit's mod menu:
- **Post today's run:** creates the day's post if it doesn't exist yet. There's only ever one
  post per day; the midnight scheduler normally makes it.
- **Preview or regenerate a day:** see any day's route, or re-roll it.
- **Stamp stats:** what share of daily stops earned ink, silver and gold, to tune difficulty.

## How it's built

- **Devvit Web** interactive post: an inline splash (`splash.html`, the LED departure board)
  opens the full game (`game.html`). The game uses **Phaser 4**.
- **Server:** Hono routes on Devvit, with Redis for runs, stamps, streaks, leaderboards and
  ghosts, realtime for the on-shift count, and the scheduler for the daily post and shift report.
- **Fair scoring:** the game client never sends a score. It sends only the brake inputs (notch
  changes with tick numbers). The server replays them through the same deterministic physics
  (`src/shared/sim`: fixed 60 Hz, no floating-point trigonometry, no randomness, no clocks) and
  scores the replay itself.
- **Routes** are seeded from the date (`src/shared/route-gen.ts`), with hand-picked key days in
  `src/shared/route-overrides.ts`.
- **Art:** all pixel art, station stamps and landmarks are original, generated by scripts in
  `tools/art`. There are no real railway logos, official fonts or station melodies. Text uses the
  DotGothic16 font.

### Project layout

```
src/client    splash + game (Phaser scenes, HUD, cards)
src/server    Hono API, scheduler, menu actions, Redis logic
src/shared    the physics sim, scoring, routes, stations, stamps, streaks (shared by both)
tests/e2e     Playwright tests against the built client
tools/art     the art generators
```

### Commands

- `npm run dev`: playtest in your Devvit test subreddit (`npx devvit playtest <subreddit>`).
- `npm run build`: build the client and server.
- `npm run test:unit`: physics, scoring, routes and server logic (Vitest).
- `npm run test:e2e`: end-to-end tests in Chrome at phone and desktop sizes (Playwright).
- `npm run deploy`: type check, lint and upload a new version.
- `npm run art`: regenerate the art.

Requires Node 22.

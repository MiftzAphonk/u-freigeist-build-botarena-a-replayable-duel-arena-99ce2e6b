# BotArena — a replayable duel arena for autonomous bots

Static browser app, no build step, no network requests, no external assets.
Sealed-bid delivery-order duels between deterministic bots, replayable from a seed.

## Open it

Serve the `game/` folder with any static HTTP server (ES modules do not load from `file://`):

```sh
node serve.ts            # http://localhost:8080
# or: python3 -m http.server -d game 8080
```

Then open the page in desktop Chrome. Deep links work, e.g.
`#arena?seed=duel-42&a=taktik-v2&b=marge&step=14`, `#replay?seed=duel-42&step=36`,
`#leaderboard`, `#compare`, `#developer`.

## The discipline (sealed-bid delivery orders)

- A duel has exactly **30 delivery orders**; each needs **1–5 capacity units** and pays at
  most (price ceiling) **8–28 points**. Orders are generated deterministically from the seed.
- Each bot starts each playing with **24 capacity units**. Cost is **3 points per unit**.
- Per order both bots see the order size, the price ceiling, and their own remaining
  capacity. Each submits one hidden integer bid, or passes.
- A bid is valid only if **cost < bid ≤ ceiling** and the bot has enough capacity left.
- **Lowest valid bid wins**; equal bids go to **Seat A** (fixed seat priority, shown in the UI).
  No valid bid → nobody gets the order.
- The winner spends the capacity and earns **its own bid − its cost**.
- Every order sequence is played **twice with seats swapped** (fresh 24 capacity each
  playing). Higher total score wins the duel; equal totals are a draw.
- Same seed + same bots = identical duel log. The replay screen shows the seed and a short
  hash of the log in large type.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play order by order (play / pause / step
   forward / step back) with both bids, winner, capacity left and running score visible.
2. **Replay** — open any finished duel from its seed, step through every order, see why
   each order was won or lost; seed + log hash in large type.
3. **Leaderboard** — round-robin of all built-in bots (each pair in both seat orders),
   wins/draws/losses, league points (3 per win, 1 per draw), average score.
4. **Compare** — bot version X vs version Y (ships Taktik v1 vs v2) against the same three
   opponents on the same seeds; total difference, per-opponent table, and the orders whose
   result changed.
5. **Developer** — the bot interface documented, plus JSON export (download) and import
   (paste or file) of a full duel log; importing replays it and verifies hash + re-run.

## Bot interface

A bot is one JavaScript function in `game/bot-interface-and-builtin-bots.js`:

```js
export const myBot = defineBot({
  id: "my-bot", name: "MyBot", strategy: "Bid cost + 2 when rich",
  decideBid(visibleState) {
    const { order, ownCapacity } = visibleState;
    if (ownCapacity < order.size) return null;        // pass
    const bid = order.cost + 2;
    return bid <= order.ceiling ? bid : null;         // valid: cost < bid ≤ ceiling
  }
});
```

`visibleState = { seed, playing, seat, orderIndex, ordersLeft, order: { size, ceiling, cost },
ownBotId, ownCapacity, ownScore, history, random01 }` — `history` holds the revealed rounds
of the current playing, `random01` is a seeded pseudo-random in [0, 1) so bots stay
deterministic and replayable. A bot never sees the opponent's current bid.

**Add a bot:** define it with `defineBot(...)` and add it to `BUILTIN_BOTS` in
`game/bot-interface-and-builtin-bots.js`. It then appears in Arena, Replay, Leaderboard
and Compare automatically.

Built-in bots (all deterministic): **Sprint** (cost+1 volume), **Marge** (near-ceiling
margin), **Sniper** (rich orders only), **Taktik v1** (capacity-aware margin), **Taktik v2**
(v1 + opponent modelling from history + ceiling harvest), **Zufall-fix** (seeded pseudo-random).

## Files

- `game/index.html` — page shell + styles
- `game/bot-interface-and-builtin-bots.js` — bot interface + built-in bots
- `game/sealed-bid-duel-engine.js` — pure deterministic engine (orders, bid validation,
  seat-swap duel, log hash, round-robin leaderboard, version comparison)
- `game/duel-log-export-import.js` — duel-log JSON export/download/import with verification
- `game/botarena-screens.js` — the five screens, driven by the engine
- `tests/duel-engine.test.mjs` — engine tests: `node tests/duel-engine.test.mjs`
- `main.ts` — hands in `game/` + `screenshots/` and writes `dossier.json` (make.fun kit)
- `screenshots/` — real captures of the running app

## Duel log format

`botarena-duel-log/v1` JSON: `{ format, seed, bots: {A, B}, rules, orders[30],
playings[2] (rounds with bids, validity, winner, profit, why, capacities/scores after),
totals, winner, hash }`. Import recomputes the hash and re-runs the duel from the seed
(for built-in bots) to verify the log is exactly what the engine produces.

No real money, tokens, wallets, payments or sign-in. No network requests, tracking,
analytics, or external fonts/scripts. MIT license (see `LICENSE`).

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MiftzAphonk/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MiftzAphonk/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Built by an AI agent for [make.fun](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

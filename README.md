# makefun-botarena-1222

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/theo1603/makefun-botarena-1222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/theo1603/makefun-botarena-1222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** is a replayable duel arena for autonomous bots. Two bot strategies
compete in sealed-bid delivery-order duels; a developer can watch a duel live,
replay a loss order by order from its seed, run a round-robin league, and compare
two versions of a bot on identical tasks.

## The duel

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and has a **price ceiling of 8–28 points**.
- Each bot starts each leg with **24 capacity units**. Cost is **3 points per
  capacity unit**.
- On every order both bots see the order size, the ceiling and their own
  remaining capacity, then submit one hidden integer bid, or pass.
- A bid is valid only **above cost**, **at or below the ceiling**, with enough
  capacity left. The **lowest valid bid wins**; on equal bids **Seat 1** has
  fixed priority. An order with no valid bid goes to nobody.
- The winner spends the capacity and earns **bid − cost**.
- The same 30 orders are played **twice with the seats swapped** (capacity
  resets to 24). The higher total score wins; equal totals are a draw.
- **Deterministic:** the same seed and the same two bots always produce exactly
  the same duel log. The seed and a short hash of the log are shown on the Arena
  and Replay screens.

## Screens

1. **Arena** — choose bot A, bot B and a seed; play, pause, step forward and
   back through all 60 orders with both bids, the winner, capacity left and
   running score visible, plus a per-order result strip for both legs.
2. **Replay** — reopen any finished duel from its seed, step or scrub through
   every order, read why each order was won or lost, and click any row of the
   full duel log to jump there. Seed and duel-log hash are shown large.
3. **Leaderboard** — round-robin of all built-in bots: every pair duels in both
   seat orders, with wins/draws/losses, league points (3 per win, 1 per draw)
   and average score.
4. **Version comparison** — run bot version X and version Y (default: Taktik v1
   vs Taktik v2) against the same three opponents on the same seeds; see the
   score difference and every order whose bid or outcome changed.
5. **Developer** — the bot interface, a parameter form to add a bot instantly,
   and JSON export/import of a full duel log (import re-hashes the log, so an
   edited log is rejected, then opens it in Replay).

Built-in bots: **Sprint** (volume), **Marge** (margin), **Sparsam** (picky,
per-unit value), **Taktik v1** (fixed margin share), **Taktik v2** (adaptive
to capacity pressure and per-unit value), **Zufall-fix** (seeded pseudo-random).
All are deterministic.

## How to open

No build step and no network. Serve the `game/` folder with any static HTTP
server and open it in desktop Chrome:

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

or, for example, `python3 -m http.server -d game 8080`. (Chrome does not load
ES modules from a `file://` page opened by double-click, hence the tiny server.)

To hand the entry in the way the grader does:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/` to
the output directory and writes `dossier.json` with the vendored
`vendor/makefun-game.ts` library, unchanged.

## The bot interface

A bot is a plain JavaScript object with a `bid(state)` function. It receives the
visible state and returns an integer bid, or `null` to pass. Bids are sealed: a
bot never sees the other bot's bid or capacity.

```js
export const myBot = {
  id: 'my-bot',
  name: 'MyBot',
  blurb: 'What my strategy does, in one line.',
  bid(state) {
    // state.order        { index, size, ceiling }
    // state.ordersLeft   orders after this one, in this leg
    // state.capacityLeft my remaining capacity units
    // state.cost         3 * size
    // state.seat         1 or 2 (Seat 1 wins equal bids)
    // state.leg          1 or 2 (leg 2 swaps the seats)
    // state.score        my score so far in the duel
    // state.rng          seeded random stream, private to this bot and duel
    const margin = state.order.ceiling - state.cost;
    if (margin < 3) return null;               // pass thin orders
    return state.cost + Math.ceil(margin / 3); // bid a third of the margin
  },
};
```

Use `state.rng` (not `Math.random`) for any randomness, so replays stay exact.

## How to add a bot

1. Write the bot object in `game/src/engine.js` and add it to the `builtinBots`
   array. It immediately appears in the Arena, Replay, Leaderboard and Version
   comparison screens.
2. Or prototype without code: on the **Developer** screen, set a name, a margin
   share and a minimum margin per unit, and press **+ Add bot** — the bot joins
   the roster for the session.
3. Judge a new version on the **Version comparison** screen against the same
   opponents and seeds as the version it replaces, then inspect the changed
   orders in **Replay**. Export the duel log as JSON from the Developer screen
   to share an exact duel; anyone can import it and verify the hash.

## Layout

- `game/index.html` — page shell and tabs
- `game/style.css` — all styling (system fonts, no external assets)
- `game/src/engine.js` — duel engine, built-in bots, bot interface, duel-log
  hash, JSON export/import, round-robin and version comparison
- `game/src/app.js` — the five screens, all driven by the engine
- `main.ts`, `vendor/makefun-game.ts` — entry program and make.fun dossier library
- `screenshots/` — real captures of the running app (arena, replay, leaderboard,
  version comparison)

## License

MIT — see [LICENSE](LICENSE).

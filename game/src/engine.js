// BotArena duel engine: sealed-bid delivery orders, fully deterministic per seed.
// Rules: 30 orders (size 1-5, ceiling 8-28), each bot starts a leg with 24 capacity,
// cost is 3 points per capacity unit, a valid bid is an integer above cost and at or
// below the ceiling with enough capacity left, the lowest valid bid wins, equal bids
// go to Seat 1 (the fixed seat priority), the winner spends the capacity and earns
// bid minus cost. The same 30 orders are played twice with the seats swapped and the
// higher total score wins the duel; equal totals are a draw.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 1; // Seat 1 wins equal bids, in both legs.

// ---- deterministic randomness -------------------------------------------------

/** Hash any seed text to a 32-bit integer (FNV-1a). */
export function seedToInt(seed) {
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A small seeded PRNG (mulberry32): same seed, same stream, every run. */
export function makeRng(seed) {
  let a = seedToInt(seed);
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 delivery orders of a duel, generated from the seed alone. */
export function ordersFromSeed(seed) {
  const rng = makeRng(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(rng() * 5), // 1..5 capacity units
      ceiling: 8 + Math.floor(rng() * 21), // 8..28 points
    });
  }
  return orders;
}

// ---- the bot interface --------------------------------------------------------
// A bot is an object { id, name, blurb, bid(state) }.
// bid(state) returns an integer bid, or null to pass. The visible state is:
//   state.order        { index, size, ceiling }  the order on the table
//   state.ordersLeft   orders still to come after this one, in this leg
//   state.capacityLeft this bot's own remaining capacity units
//   state.cost         this bot's cost for the order (3 * size)
//   state.seat         1 or 2 (Seat 1 wins equal bids)
//   state.leg          1 or 2 (the second leg swaps the seats)
//   state.score        this bot's score so far in the whole duel
//   state.rng          a seeded random stream private to this bot and duel
// Bids are sealed: a bot never sees the other bot's bid or capacity.

function clampBid(wanted, state) {
  const { size, ceiling } = state.order;
  if (state.capacityLeft < size) return null;
  const bid = Math.round(wanted);
  if (bid <= state.cost || bid > ceiling) return null;
  return bid;
}

/** Sprint: bids just above cost to win as many orders as possible. */
export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  blurb: 'Volume hunter: bids just over cost and takes almost every order it can carry.',
  bid(state) {
    return clampBid(state.cost + state.order.size + 2, state);
  },
};

/** Marge: bids close to the ceiling, only where the margin is fat. */
export const margeBot = {
  id: 'marge',
  name: 'Marge',
  blurb: 'Margin first: asks near the ceiling and passes thin orders entirely.',
  bid(state) {
    const margin = state.order.ceiling - state.cost;
    if (margin < 9) return null;
    return clampBid(state.order.ceiling - Math.max(3, Math.floor(margin / 3)), state);
  },
};

/** Sparsam: picky, only orders paying well per capacity unit. */
export const sparsamBot = {
  id: 'sparsam',
  name: 'Sparsam',
  blurb: 'Picky saver: only bids when the ceiling pays at least 2 points per unit over cost.',
  bid(state) {
    const perUnit = (state.order.ceiling - state.cost) / state.order.size;
    if (perUnit < 2) return null;
    return clampBid(state.cost + Math.ceil(state.order.size * 2.3), state);
  },
};

/** Taktik v1: the first adaptive attempt — one fixed share of the margin. */
export const taktikV1Bot = {
  id: 'taktik-v1',
  name: 'Taktik v1',
  blurb: 'Adaptive v1: always asks 45% of the margin, whatever the capacity situation.',
  bid(state) {
    const margin = state.order.ceiling - state.cost;
    if (margin < 3) return null;
    return clampBid(state.cost + Math.max(1, Math.round(margin * 0.45)), state);
  },
};

/** Taktik v2: adapts share to capacity pressure and per-unit value, clears late. */
export const taktikV2Bot = {
  id: 'taktik-v2',
  name: 'Taktik v2',
  blurb: 'Adaptive v2: reads capacity pressure and margin per unit; discounts capacity that would expire unused.',
  bid(state) {
    const { size, ceiling } = state.order;
    const margin = ceiling - state.cost;
    if (margin < 4) return null;
    const perUnit = margin / size;
    const pressure = state.capacityLeft / Math.max(1, state.ordersLeft + 1);
    const spare = state.capacityLeft - state.ordersLeft * 2.2; // capacity likely to expire
    let share;
    if (spare > 6) share = 0.34; // clearance: win it cheap rather than waste the truck
    else if (perUnit >= 3) share = 0.72; // rich order: keep most of the margin
    else if (perUnit >= 1.6) share = pressure > 0.7 ? 0.62 : 0.74;
    else share = 0.85; // thin order: only take it at a good price
    if (state.ordersLeft <= 3 && state.capacityLeft >= size) share = Math.min(share, 0.3);
    return clampBid(state.cost + Math.max(1, Math.round(margin * share)), state);
  },
};

/** Zufall-fix: seeded pseudo-random bids, identical on every replay. */
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  blurb: 'Seeded dice: bids a random point between cost and ceiling, passes 10% of orders.',
  bid(state) {
    const margin = state.order.ceiling - state.cost;
    if (margin < 1) return null;
    if (state.rng() < 0.1) return null;
    return clampBid(state.cost + 1 + Math.floor(Math.pow(state.rng(), 0.55) * margin), state);
  },
};

/** All built-in bots, in roster order. Custom bots are appended at runtime. */
export const builtinBots = [sprintBot, margeBot, taktikV1Bot, taktikV2Bot, sparsamBot, zufallFixBot];

/** Build a bot from simple parameters (the Developer page's add-a-bot form). */
export function makeCustomBot({ name, marginShare, minMarginPerUnit }) {
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return {
    id,
    name,
    blurb: `Custom: asks ${Math.round(marginShare * 100)}% of the margin, needs ${minMarginPerUnit} pts/unit.`,
    bid(state) {
      const margin = state.order.ceiling - state.cost;
      if (margin / state.order.size < minMarginPerUnit) return null;
      return clampBid(state.cost + Math.max(1, Math.round(margin * marginShare)), state);
    },
  };
}

// ---- running a duel -----------------------------------------------------------

function bidIsValid(bid, order, capacityLeft) {
  return (
    Number.isInteger(bid) &&
    bid > COST_PER_UNIT * order.size &&
    bid <= order.ceiling &&
    capacityLeft >= order.size
  );
}

function whyText(entry, nameOf) {
  const { order, bids, winnerId, earn } = entry;
  const [a, b] = entry.seatIds;
  const validA = bids[a] !== null && entry.valid[a];
  const validB = bids[b] !== null && entry.valid[b];
  if (!winnerId) {
    if (order.ceiling <= COST_PER_UNIT * order.size)
      return `No valid bid is possible: ceiling ${order.ceiling} is not above cost ${COST_PER_UNIT * order.size}. Order goes to nobody.`;
    return 'Both bots passed or bid invalidly, so the order goes to nobody.';
  }
  const loserId = winnerId === a ? b : a;
  if (bids[loserId] === null)
    return `${nameOf(winnerId)} wins unopposed: ${nameOf(loserId)} passed. Earns ${earn} (bid ${bids[winnerId]} − cost ${COST_PER_UNIT * order.size}).`;
  if (!entry.valid[loserId])
    return `${nameOf(winnerId)} wins: ${nameOf(loserId)}'s bid ${bids[loserId]} was invalid (must be above cost ${COST_PER_UNIT * order.size}, at most ceiling ${order.ceiling}, with capacity left). Earns ${earn}.`;
  if (bids[a] === bids[b])
    return `Equal bids at ${bids[a]}: Seat 1 priority gives the order to ${nameOf(winnerId)}. Earns ${earn} (bid − cost).`;
  return `${nameOf(winnerId)} underbid ${nameOf(loserId)} ${bids[winnerId]} vs ${bids[loserId]} and earns ${earn} (bid − cost ${COST_PER_UNIT * order.size}), spending ${order.size} capacity.`;
}

/**
 * Run a full duel: the seed's 30 orders played twice, seats swapped in leg 2.
 * Returns the complete duel log; the same seed and bots always return the same log.
 */
export function runDuel(seed, botA, botB) {
  const orders = ordersFromSeed(seed);
  const bots = { [botA.id]: botA, [botB.id]: botB };
  const nameOf = (id) => bots[id]?.name ?? id;
  const rngs = {
    [botA.id]: makeRng(`bot:${seed}:${botA.id}`),
    [botB.id]: makeRng(`bot:${seed}:${botB.id}`),
  };
  const scores = { [botA.id]: 0, [botB.id]: 0 };
  const entries = [];

  for (let leg = 1; leg <= 2; leg++) {
    const seatIds = leg === 1 ? [botA.id, botB.id] : [botB.id, botA.id]; // seats swapped
    const capacity = { [botA.id]: START_CAPACITY, [botB.id]: START_CAPACITY };
    for (const order of orders) {
      const bids = {};
      const valid = {};
      seatIds.forEach((id, i) => {
        const raw = bots[id].bid({
          order,
          ordersLeft: ORDERS_PER_DUEL - order.index,
          capacityLeft: capacity[id],
          cost: COST_PER_UNIT * order.size,
          seat: i + 1,
          leg,
          score: scores[id],
          rng: rngs[id],
        });
        bids[id] = raw === null || raw === undefined ? null : raw;
        valid[id] = bidIsValid(bids[id], order, capacity[id]);
      });
      let winnerId = null;
      const [s1, s2] = seatIds;
      if (valid[s1] && valid[s2]) winnerId = bids[s1] <= bids[s2] ? s1 : s2; // Seat 1 wins ties
      else if (valid[s1]) winnerId = s1;
      else if (valid[s2]) winnerId = s2;
      let earn = 0;
      if (winnerId) {
        earn = bids[winnerId] - COST_PER_UNIT * order.size;
        capacity[winnerId] -= order.size;
        scores[winnerId] += earn;
      }
      const entry = {
        step: entries.length + 1,
        leg,
        order,
        seatIds: [...seatIds],
        bids,
        valid,
        winnerId,
        earn,
        capacityAfter: { ...capacity },
        scoreAfter: { ...scores },
      };
      entry.why = whyText(entry, nameOf);
      entries.push(entry);
    }
  }

  const winnerId = scores[botA.id] === scores[botB.id] ? null : scores[botA.id] > scores[botB.id] ? botA.id : botB.id;
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    bots: [
      { id: botA.id, name: botA.name },
      { id: botB.id, name: botB.name },
    ],
    rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT, seatPriority: SEAT_PRIORITY },
    orders,
    entries,
    finalScores: scores,
    winnerId,
  };
  log.hash = duelLogHash(log);
  return log;
}

/** Short hash of a duel log (FNV-1a over its canonical JSON, hash field excluded). */
export function duelLogHash(log) {
  const { hash, ...rest } = log;
  const text = canonicalJson(rest);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193);
    h2 = Math.imul(h2 ^ text.charCodeAt(i), 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}

/** JSON with sorted keys, so a log hashes and exports identically every time. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// ---- duel log export / import (Developer page) --------------------------------

/** Export a full duel log as pretty JSON text, ready to save or share. */
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

/** Import and validate a duel log JSON text; throws with a readable reason. */
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON.');
  }
  if (log?.format !== 'botarena-duel-log/v1') throw new Error('Missing format "botarena-duel-log/v1".');
  if (!Array.isArray(log.entries) || log.entries.length !== ORDERS_PER_DUEL * 2)
    throw new Error(`A duel log has exactly ${ORDERS_PER_DUEL * 2} entries (30 orders × 2 legs).`);
  if (!Array.isArray(log.bots) || log.bots.length !== 2) throw new Error('A duel log names exactly two bots.');
  const recomputed = duelLogHash(log);
  if (log.hash !== recomputed)
    throw new Error(`Hash mismatch: log says ${log.hash}, its contents hash to ${recomputed}. The log was edited.`);
  return log;
}

// ---- leaderboard and version comparison ---------------------------------------

/**
 * Round-robin leaderboard: every pair of bots duels in both seat orders
 * (A listed first on seed `seedBase`, B listed first on the next seed).
 * League points: 3 per win, 1 per draw. Sorted by points, then average score.
 */
export function runRoundRobin(bots, seedBase) {
  const table = new Map(
    bots.map((b) => [b.id, { bot: b, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreTotal: 0 }]),
  );
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const [first, second, seed] of [
        [bots[i], bots[j], `${seedBase}-${i}${j}a`],
        [bots[j], bots[i], `${seedBase}-${i}${j}b`],
      ]) {
        const log = runDuel(seed, first, second);
        duels.push(log);
        for (const bot of [first, second]) {
          const row = table.get(bot.id);
          row.played += 1;
          row.scoreTotal += log.finalScores[bot.id];
          if (log.winnerId === null) { row.draws += 1; row.points += 1; }
          else if (log.winnerId === bot.id) { row.wins += 1; row.points += 3; }
          else row.losses += 1;
        }
      }
    }
  }
  const rows = [...table.values()]
    .map((r) => ({ ...r, avgScore: r.played ? r.scoreTotal / r.played : 0 }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.bot.name.localeCompare(y.bot.name));
  return { rows, duels };
}

/**
 * Version comparison: bot X and bot Y each duel the same three opponents on the
 * same seeds. Returns per-opponent results plus every order whose outcome changed.
 */
export function compareBotVersions(botX, botY, opponents, seedBase) {
  const matches = opponents.map((opponent, k) => {
    const seed = `${seedBase}-vs-${opponent.id}`;
    const logX = runDuel(seed, botX, opponent);
    const logY = runDuel(seed, botY, opponent);
    const changedOrders = [];
    for (let s = 0; s < logX.entries.length; s++) {
      const ex = logX.entries[s];
      const ey = logY.entries[s];
      const outcomeX = ex.winnerId === botX.id ? `won +${ex.earn}` : ex.winnerId === opponent.id ? 'lost' : 'nobody';
      const outcomeY = ey.winnerId === botY.id ? `won +${ey.earn}` : ey.winnerId === opponent.id ? 'lost' : 'nobody';
      if (outcomeX !== outcomeY || ex.bids[botX.id] !== ey.bids[botY.id]) {
        changedOrders.push({
          leg: ex.leg,
          order: ex.order,
          bidX: ex.bids[botX.id],
          bidY: ey.bids[botY.id],
          bidOpponentX: ex.bids[opponent.id],
          bidOpponentY: ey.bids[opponent.id],
          outcomeX,
          outcomeY,
        });
      }
    }
    return {
      opponent,
      seed,
      scoreX: logX.finalScores[botX.id],
      scoreOpponentVsX: logX.finalScores[opponent.id],
      scoreY: logY.finalScores[botY.id],
      scoreOpponentVsY: logY.finalScores[opponent.id],
      hashX: logX.hash,
      hashY: logY.hash,
      changedOrders,
    };
  });
  const totalX = matches.reduce((sum, m) => sum + m.scoreX, 0);
  const totalY = matches.reduce((sum, m) => sum + m.scoreY, 0);
  return { botX, botY, matches, totalX, totalY, diff: totalY - totalX };
}
